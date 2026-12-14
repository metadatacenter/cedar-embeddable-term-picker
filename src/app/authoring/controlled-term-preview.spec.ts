import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ControlledTermSet } from './field';
import {
  buildSingleBranchRootAlternative,
  buildVersionContext,
  classifyMembershipVerdict,
  evaluateOfflineExplicitListMembership,
  extractVersionBinding,
  isDeletedByActions,
  isSimpleExplicitList,
  parseIntegratedSearchResponse,
  sampleSimpleExplicitList,
  serializePreviewConstraints,
} from './controlled-term-preview';
import {
  fetchIntegratedSearchSample,
  PREVIEW_MAX_RESULTS,
  PREVIEW_PAGE_SIZE,
  verifyPreviewTerm,
} from './controlled-term-preview-client';

describe('controlled-term preview model and client', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('serializePreviewConstraints', () => {
    it('serializes the constrained search request without field labels, descriptions, annotations or defaults', () => {
      const set: ControlledTermSet = {
        constraints: [
          {
            sourceType: 'ontology',
            ontologyId: 'DOID',
            ontologyName: 'Human Disease Ontology',
            iri: 'http://purl.obolibrary.org/obo/doid.owl',
            sourceSystem: 'bioportal',
            version: { id: 'sha256:doid-1', effectiveDate: '2026-06-30', declaredVersion: 'DOID 2026-06' },
          },
          {
            sourceType: 'ontology-branch',
            sourceId: 'CL',
            source: 'Cell Ontology',
            branchRootId: 'http://purl.obolibrary.org/obo/CL_0000066',
            branchRootName: 'epithelial cell',
            searchDepth: 2,
          },
          {
            sourceType: 'value-set',
            sourceId: 'https://example.org/vs/status+v1%2B2',
            sourceName: 'Status',
            ontologyId: 'CEDARVS',
          },
          {
            sourceType: 'ontology-term',
            sourceId: 'http://purl.obolibrary.org/obo/NCIT_C123%2F4#frag',
            sourceName: 'Exact Term',
            ontologyId: 'NCIT',
            termType: 'OntologyClass',
          },
        ],
        actions: [
          {
            action: 'delete',
            termUri: 'http://purl.obolibrary.org/obo/CL_0000067',
            sourceUri: 'http://purl.obolibrary.org/obo/CL_0000066',
            source: 'CL',
            type: 'OntologyClass',
          },
        ],
      };

      const serialized = serializePreviewConstraints(set);
      expect(serialized).not.toBeNull();
      expect(serialized!.ontologies).toHaveLength(1);
      expect(serialized!.ontologies[0]).toMatchObject({
        uri: 'https://data.bioontology.org/ontologies/DOID',
        acronym: 'DOID',
        iri: 'http://purl.obolibrary.org/obo/doid.owl',
        sourceSystem: 'bioportal',
        version: { id: 'sha256:doid-1', effectiveDate: '2026-06-30', declaredVersion: 'DOID 2026-06' },
      });
      expect(serialized!.branches[0]).toMatchObject({
        uri: 'http://purl.obolibrary.org/obo/CL_0000066',
        acronym: 'CL',
        maxDepth: 2,
      });
      // Exact IRI spelling is preserved verbatim, never double-encoded or decoded.
      expect(serialized!.valueSets[0]!.uri).toBe('https://example.org/vs/status+v1%2B2');
      expect(serialized!.classes[0]!.uri).toBe('http://purl.obolibrary.org/obo/NCIT_C123%2F4#frag');
      expect(serialized!.actions).toEqual(set.actions);
      expect(Object.hasOwn(serialized!, 'defaultValue')).toBe(false);
      expect(JSON.stringify(serialized)).not.toContain('schema:name');
      expect(JSON.stringify(serialized)).not.toContain('schema:description');
    });

    it('returns null for empty, unidentified or malformed constraints', () => {
      expect(serializePreviewConstraints(undefined)).toBeNull();
      expect(serializePreviewConstraints({ constraints: [], actions: [] })).toBeNull();
      expect(
        serializePreviewConstraints({
          constraints: [{ sourceType: 'ontology', ontologyId: '' }],
          actions: [],
        }),
      ).toBeNull();
    });
  });

  describe('buildVersionContext', () => {
    it('classifies all-pinned, mixed, and unpinned contexts plus action counts', () => {
      expect(extractVersionBinding(undefined)).toEqual({ pinned: false });
      expect(extractVersionBinding('')).toEqual({ pinned: false });
      expect(extractVersionBinding('latest')).toEqual({ pinned: false });
      expect(extractVersionBinding({ id: 'LATEST' })).toEqual({ pinned: false });
      expect(extractVersionBinding('sha256:raw')).toEqual({ pinned: true, versionId: 'sha256:raw' });

      const mixed = serializePreviewConstraints({
        constraints: [
          {
            sourceType: 'ontology',
            ontologyId: 'DOID',
            ontologyName: 'Disease',
            version: { id: 'sha256:1', declaredVersion: 'v1', effectiveDate: '2026-01-01' },
          },
          {
            sourceType: 'ontology-branch',
            sourceId: 'CL',
            branchRootId: 'http://purl.obolibrary.org/obo/CL_0000066',
            branchRootName: 'epithelial cell',
            searchDepth: 1,
          },
        ],
        actions: [
          {
            action: 'delete',
            termUri: 'http://purl.obolibrary.org/obo/CL_0000067',
            sourceUri: 'http://purl.obolibrary.org/obo/CL_0000066',
            source: 'CL',
            type: 'OntologyClass',
          },
          {
            action: 'move',
            to: 0,
            termUri: 'http://purl.obolibrary.org/obo/CL_0000068',
            sourceUri: 'http://purl.obolibrary.org/obo/CL_0000066',
            source: 'CL',
            type: 'OntologyClass',
          },
        ],
      })!;

      const summary = buildVersionContext(mixed);
      expect(summary.binding).toBe('mixed');
      expect(summary.deleteActionCount).toBe(1);
      expect(summary.moveActionCount).toBe(1);
      expect(summary.sources[0]).toMatchObject({
        kind: 'ontology',
        pinned: true,
        versionId: 'sha256:1',
        declaredVersion: 'v1',
        effectiveDate: '2026-01-01',
      });
      expect(summary.sources[1]).toMatchObject({
        kind: 'branch',
        pinned: false,
        maxDepth: 1,
      });

      const allPinned = serializePreviewConstraints({
        constraints: [
          {
            sourceType: 'ontology',
            ontologyId: 'DOID',
            ontologyName: 'Disease',
            version: { id: 'sha256:1' },
          },
        ],
        actions: [],
      })!;
      expect(buildVersionContext(allPinned).binding).toBe('all-pinned');

      const unpinned = serializePreviewConstraints({
        constraints: [{ sourceType: 'ontology', ontologyId: 'DOID', ontologyName: 'Disease' }],
        actions: [],
      })!;
      expect(buildVersionContext(unpinned).binding).toBe('unpinned');
    });
  });

  describe('buildSingleBranchRootAlternative', () => {
    const pinnedBranch: ControlledTermSet = {
      constraints: [
        {
          sourceType: 'ontology-branch',
          sourceId: 'CL',
          source: 'Cell Ontology',
          branchRootId: 'http://purl.obolibrary.org/obo/CL_0000066',
          branchRootName: 'epithelial cell',
          searchDepth: 2,
          iri: 'http://purl.obolibrary.org/obo/cl.owl',
          sourceSystem: 'bioportal',
          version: { id: 'sha256:cl-1', effectiveDate: '2026-07-01', declaredVersion: 'CL 2026-07' },
          links: { landingPage: 'https://example.org/cl' },
        },
      ],
      actions: [
        {
          action: 'delete',
          termUri: 'http://purl.obolibrary.org/obo/CL_0000067',
          sourceUri: 'http://purl.obolibrary.org/obo/CL_0000066',
          source: 'CL',
          type: 'OntologyClass',
        },
      ],
    };

    it('adds the branch root as an OntologyClass while preserving pin, depth, provenance, links and actions', () => {
      const snapshotBefore = structuredClone(pinnedBranch);
      const captured = serializePreviewConstraints(pinnedBranch);
      const alt = buildSingleBranchRootAlternative(pinnedBranch, captured);

      expect(alt).not.toBeNull();
      expect(alt!.rootIri).toBe('http://purl.obolibrary.org/obo/CL_0000066');
      expect(alt!.rootLabel).toBe('epithelial cell');
      expect(alt!.acronym).toBe('CL');
      expect(alt!.maxDepth).toBe(2);
      expect(alt!.valueConstraints.branches).toEqual(captured!.branches);
      expect(alt!.valueConstraints.actions).toEqual(captured!.actions);
      expect(alt!.valueConstraints.classes).toHaveLength(1);
      expect(alt!.valueConstraints.classes[0]!).toMatchObject({
        uri: 'http://purl.obolibrary.org/obo/CL_0000066',
        prefLabel: 'epithelial cell',
        label: 'epithelial cell',
        source: 'CL',
        type: 'OntologyClass',
        iri: 'http://purl.obolibrary.org/obo/cl.owl',
        sourceSystem: 'bioportal',
        version: { id: 'sha256:cl-1', effectiveDate: '2026-07-01', declaredVersion: 'CL 2026-07' },
        links: { landingPage: 'https://example.org/cl' },
      });
      // Original constraint set is never mutated.
      expect(pinnedBranch).toEqual(snapshotBefore);
    });

    it('refuses ambiguous or non-single-branch constraints', () => {
      const unionSet: ControlledTermSet = {
        constraints: [
          pinnedBranch.constraints[0]!,
          { sourceType: 'ontology', ontologyId: 'DOID', ontologyName: 'Disease' },
        ],
        actions: [],
      };
      expect(buildSingleBranchRootAlternative(unionSet, serializePreviewConstraints(unionSet))).toBeNull();

      const missingName: ControlledTermSet = {
        constraints: [
          {
            sourceType: 'ontology-branch',
            sourceId: 'CL',
            branchRootId: 'http://purl.obolibrary.org/obo/CL_0000066',
            branchRootName: '   ',
          },
        ],
        actions: [],
      };
      expect(buildSingleBranchRootAlternative(missingName, serializePreviewConstraints(missingName))).toBeNull();

      const missingAcronym: ControlledTermSet = {
        constraints: [
          {
            sourceType: 'ontology-branch',
            sourceId: '',
            branchRootId: 'http://purl.obolibrary.org/obo/CL_0000066',
            branchRootName: 'epithelial cell',
          },
        ],
        actions: [],
      };
      expect(buildSingleBranchRootAlternative(missingAcronym, serializePreviewConstraints(missingAcronym))).toBeNull();

      const rootDeleted: ControlledTermSet = {
        constraints: [pinnedBranch.constraints[0]!],
        actions: [
          {
            action: 'delete',
            termUri: 'http://purl.obolibrary.org/obo/CL_0000066',
            sourceUri: 'http://purl.obolibrary.org/obo/CL_0000066',
            source: 'CL',
            type: 'OntologyClass',
          },
        ],
      };
      expect(buildSingleBranchRootAlternative(rootDeleted, serializePreviewConstraints(rootDeleted))).toBeNull();

      const ontologyOnly: ControlledTermSet = {
        constraints: [{ sourceType: 'ontology', ontologyId: 'DOID', ontologyName: 'Disease' }],
        actions: [],
      };
      expect(buildSingleBranchRootAlternative(ontologyOnly, serializePreviewConstraints(ontologyOnly))).toBeNull();
    });
  });

  describe('simple explicit lists (safe local mode)', () => {
    const simpleSet: ControlledTermSet = {
      constraints: [
        { sourceType: 'ontology-term', sourceId: 'urn:term:z', sourceName: 'Zebra', ontologyId: 'TEST' },
        { sourceType: 'ontology-term', sourceId: 'urn:term:a', sourceName: 'Alpha', ontologyId: 'TEST' },
        { sourceType: 'ontology-term', sourceId: 'urn:term:m', sourceName: 'Alpine Mint', ontologyId: 'TEST' },
      ],
      actions: [],
    };

    it('detects safe explicit lists and rejects pinned, actioned or multi-source sets', () => {
      const simpleVc = serializePreviewConstraints(simpleSet)!;
      expect(isSimpleExplicitList(simpleVc)).toBe(true);

      const pinned = serializePreviewConstraints({
        constraints: [{ ...simpleSet.constraints[0]!, version: { id: 'sha256:pin' } }],
        actions: [],
      })!;
      expect(isSimpleExplicitList(pinned)).toBe(false);

      const withAction = serializePreviewConstraints({
        constraints: simpleSet.constraints,
        actions: [
          { action: 'delete', termUri: 'urn:term:z', sourceUri: 'urn:test', source: 'TEST', type: 'OntologyClass' },
        ],
      })!;
      expect(isSimpleExplicitList(withAction)).toBe(false);
    });

    it('sorts, filters, paginates locally and keeps offline membership honest', () => {
      const vc = serializePreviewConstraints(simpleSet)!;
      const page1 = sampleSimpleExplicitList(vc, '', 0, 2);
      expect(page1.localOnly).toBe(true);
      expect(page1.totalCount).toBe(3);
      expect(page1.hasMore).toBe(true);
      expect(page1.items.map((item) => [item.prefLabel, item.origin])).toEqual([
        ['Alpha', 'listed'],
        ['Alpine Mint', 'listed'],
      ]);

      const page2 = sampleSimpleExplicitList(vc, '', 2, 2);
      expect(page2.hasMore).toBe(false);
      expect(page2.items.map((item) => item.prefLabel)).toEqual(['Zebra']);

      const filtered = sampleSimpleExplicitList(vc, 'alp', 0, 10);
      expect(filtered.filtered).toBe(true);
      expect(filtered.items.map((item) => item.prefLabel)).toEqual(['Alpha', 'Alpine Mint']);

      expect(sampleSimpleExplicitList(vc, ' urn:term:a ', 0, 10).items.map((i) => i.iri)).toEqual(['urn:term:a']);
      expect(sampleSimpleExplicitList(vc, 'urn:term:A', 0, 10).items).toEqual([]);

      // Offline explicit membership never claims verified existence for a listed term.
      expect(evaluateOfflineExplicitListMembership('urn:term:a', vc)).toEqual({
        iri: 'urn:term:a',
        state: 'unresolved',
        reasonCode: 'localUnverified',
      });
      expect(evaluateOfflineExplicitListMembership('urn:term:other', vc)).toEqual({
        iri: 'urn:term:other',
        state: 'excluded',
        reasonCode: 'outsideConstraints',
      });
    });
  });

  describe('parseIntegratedSearchResponse and fetchIntegratedSearchSample', () => {
    it('parses real PagedResults shapes including capped, zero, null and inconsistent counts', () => {
      const capped = parseIntegratedSearchResponse(
        200,
        {
          totalCount: 1000,
          countCapped: true,
          currentOffset: 0,
          request: { limit: 10, offset: 0 },
          collection: [
            {
              '@id': 'http://purl.obolibrary.org/obo/DOID_4',
              prefLabel: 'disease',
              source: 'DOID',
              matchedSynonyms: ['disorder'],
            },
          ],
        },
        0,
        10,
        PREVIEW_MAX_RESULTS,
        false,
      );
      expect(capped.status).toBe('ready');
      expect(capped.countCapped).toBe(true);
      expect(capped.countReliable).toBe(true);
      expect(capped.totalCount).toBe(1000);
      expect(capped.hasMore).toBe(true);
      expect(capped.items[0]).toMatchObject({
        iri: 'http://purl.obolibrary.org/obo/DOID_4',
        prefLabel: 'disease',
        source: 'DOID',
        matchedSynonyms: ['disorder'],
        origin: 'returned',
      });

      const zero = parseIntegratedSearchResponse(200, { totalCount: 0, collection: [] }, 0, 10, 1000, false);
      expect(zero.status).toBe('ready');
      expect(zero.items).toEqual([]);
      expect(zero.totalCount).toBe(0);
      expect(zero.hasMore).toBe(false);

      const unknownTotal = parseIntegratedSearchResponse(
        200,
        { totalCount: null, collection: [{ '@id': 'urn:1', prefLabel: 'One' }] },
        0,
        1,
        1000,
        false,
      );
      expect(unknownTotal.countReliable).toBe(false);
      expect(unknownTotal.totalCount).toBeNull();
      expect(unknownTotal.hasMore).toBe(true);

      const inconsistent = parseIntegratedSearchResponse(
        200,
        { totalCount: 5, currentOffset: 10, collection: [{ '@id': 'urn:1', prefLabel: 'One' }] },
        10,
        10,
        1000,
        false,
      );
      expect(inconsistent.countReliable).toBe(false);
      expect(inconsistent.totalCount).toBeNull();

      const atBound = parseIntegratedSearchResponse(
        200,
        {
          totalCount: 2000,
          currentOffset: 990,
          collection: Array.from({ length: 10 }, (_, i) => ({ '@id': `urn:${i}`, prefLabel: `T${i}` })),
        },
        990,
        10,
        1000,
        false,
      );
      expect(atBound.hasMore).toBe(false);
      expect(atBound.pageBoundReached).toBe(true);

      const pinned422 = parseIntegratedSearchResponse(
        422,
        { errorKey: 'pinnedVersionUnavailable', message: 'Pinned version not served locally: DOID@missing' },
        0,
        10,
        1000,
        false,
      );
      expect(pinned422.status).toBe('unresolved');
      expect(pinned422.reasonCode).toBe('pinnedVersionUnavailable');

      const missingRoot404 = parseIntegratedSearchResponse(404, { message: 'Branch root absent' }, 0, 10, 1000, false);
      expect(missingRoot404.status).toBe('unresolved');
      expect(missingRoot404.reasonCode).toBe('unresolvedConstraint');

      expect(parseIntegratedSearchResponse(503, {}, 0, 10, 1000, false)).toMatchObject({
        status: 'unavailable',
        reasonCode: 'httpError',
        httpStatus: 503,
      });
      expect(parseIntegratedSearchResponse(200, { notCollection: [] }, 0, 10, 1000, false)).toMatchObject({
        status: 'unavailable',
        reasonCode: 'malformed',
      });
    });

    it('sends strict integrated-search requests with lang, handles abort and timeout quietly', async () => {
      const vc = serializePreviewConstraints({
        constraints: [{ sourceType: 'ontology', ontologyId: 'DOID', ontologyName: 'Disease' }],
        actions: [],
      })!;
      const requests: { url: string; body: Record<string, unknown> }[] = [];
      globalThis.fetch = (async (input, init) => {
        requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
        return new Response(
          JSON.stringify({ totalCount: 1, collection: [{ '@id': 'urn:doid:1', prefLabel: 'Flu' }] }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }) as typeof fetch;

      const result = await fetchIntegratedSearchSample('https://term.example/', vc, {
        query: 'flu',
        offset: 0,
        limit: PREVIEW_PAGE_SIZE,
        language: 'hu',
      });
      expect(result?.status).toBe('ready');
      expect(requests).toHaveLength(1);
      expect(requests[0]!.url).toBe('https://term.example/bioportal/integrated-search?lang=hu');
      expect(Object.keys(requests[0]!.body).sort()).toEqual(['inputText', 'limit', 'offset', 'valueConstraints']);
      expect(requests[0]!.body['inputText']).toBe('flu');

      // Blank query omits inputText cleanly.
      await fetchIntegratedSearchSample('https://term.example/', vc, { query: '   ', offset: 10 });
      expect(Object.keys(requests[1]!.body).sort()).toEqual(['limit', 'offset', 'valueConstraints']);
      expect(requests[1]!.body['offset']).toBe(10);

      // Caller abort returns null silently.
      const controller = new AbortController();
      globalThis.fetch = vi.fn(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
          }),
      );
      const pending = fetchIntegratedSearchSample('https://term.example/', vc, {
        query: '',
        offset: 0,
        signal: controller.signal,
      });
      controller.abort();
      await expect(pending).resolves.toBeNull();

      // Network failure returns unavailable quietly without throwing.
      globalThis.fetch = vi.fn(() => Promise.reject(new TypeError('offline')));
      await expect(
        fetchIntegratedSearchSample('https://term.example/', vc, { query: '', offset: 0 }),
      ).resolves.toMatchObject({ status: 'unavailable', reasonCode: 'network' });
    });
  });

  describe('membership verdict classification and validate-term client', () => {
    const vc = serializePreviewConstraints({
      constraints: [{ sourceType: 'ontology', ontologyId: 'DOID', ontologyName: 'Disease' }],
      actions: [
        { action: 'delete', termUri: 'urn:deleted', sourceUri: 'urn:doid', source: 'DOID', type: 'OntologyClass' },
        { action: 'delete', termUri: 'urn:both', sourceUri: 'urn:doid', source: 'DOID', type: 'OntologyClass' },
        { action: 'move', to: 0, termUri: 'urn:both', sourceUri: 'urn:doid', source: 'DOID', type: 'OntologyClass' },
      ],
    })!;

    it('distinguishes allowed, action-excluded, constraint-excluded, unresolved and unavailable', () => {
      expect(isDeletedByActions('urn:deleted', vc.actions)).toBe(true);
      expect(isDeletedByActions('urn:both', vc.actions)).toBe(false);

      expect(
        classifyMembershipVerdict(
          'urn:ok',
          { iri: 'urn:ok', status: 'passed', code: 'controlledTermVerified', message: 'Permitted.' },
          vc,
        ),
      ).toEqual({ iri: 'urn:ok', state: 'allowed', reasonCode: 'permitted' });

      expect(
        classifyMembershipVerdict(
          'urn:deleted',
          { iri: 'urn:deleted', status: 'failed', code: 'controlledTermMembership', message: 'Excluded.' },
          vc,
        ),
      ).toEqual({ iri: 'urn:deleted', state: 'excluded', reasonCode: 'excludedByAction' });

      expect(
        classifyMembershipVerdict(
          'urn:outside',
          { iri: 'urn:outside', status: 'failed', code: 'controlledTermMembership', message: 'Outside.' },
          vc,
        ),
      ).toEqual({ iri: 'urn:outside', state: 'excluded', reasonCode: 'outsideConstraints' });

      expect(
        classifyMembershipVerdict(
          'urn:any',
          { iri: 'urn:any', status: 'notChecked', code: 'semanticNotChecked', message: 'Not checked.' },
          vc,
        ),
      ).toEqual({ iri: 'urn:any', state: 'unresolved', reasonCode: 'notChecked' });

      expect(
        classifyMembershipVerdict(
          'urn:pin',
          {
            iri: 'urn:pin',
            status: 'unavailable',
            code: 'semanticUnavailable',
            message: 'The pinned vocabulary release is unavailable: DOID@missing',
          },
          vc,
        ),
      ).toMatchObject({ iri: 'urn:pin', state: 'unresolved', reasonCode: 'unresolvedSource' });

      expect(
        classifyMembershipVerdict(
          'urn:down',
          {
            iri: 'urn:down',
            status: 'unavailable',
            code: 'semanticUnavailable',
            message: 'A terminology source could not be read for verification.',
          },
          vc,
        ),
      ).toEqual({ iri: 'urn:down', state: 'unavailable', reasonCode: 'serviceUnavailable' });
    });

    it('posts exact termIri and valueConstraints to validate-term and respects abort', async () => {
      const payloads: unknown[] = [];
      globalThis.fetch = (async (url, init) => {
        expect(String(url)).toBe('https://term.example/bioportal/validate-term');
        payloads.push(JSON.parse(String(init?.body)));
        return new Response(
          JSON.stringify({
            iri: 'http://example.org/term+1%2B2',
            status: 'passed',
            code: 'controlledTermVerified',
            message: 'Permitted.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const verdict = await verifyPreviewTerm('https://term.example/', vc, 'http://example.org/term+1%2B2');
      expect(verdict).toEqual({ iri: 'http://example.org/term+1%2B2', state: 'allowed', reasonCode: 'permitted' });
      expect(payloads).toEqual([{ termIri: 'http://example.org/term+1%2B2', valueConstraints: vc }]);

      const controller = new AbortController();
      globalThis.fetch = vi.fn(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
          }),
      );
      const pending = verifyPreviewTerm('https://term.example/', vc, 'urn:aborted', { signal: controller.signal });
      controller.abort();
      await expect(pending).resolves.toBeNull();
    });
  });
});
