import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { CedarEmbeddableTermPicker } from './cedar-embeddable-term-picker';
import { TerminologyClient } from './search/terminology-client';
import type { ControlledTermSet } from './search/constraint-set';
import { isClassHit, type SearchResponse } from './search/search-types';

const DOID = 'http://purl.obolibrary.org/obo/';

/** A field held to a DOID branch and one NCIT class, with a property constraint beside them. */
const field: ControlledTermSet = {
  constraints: [
    {
      sourceType: 'ontology-branch',
      branchRootId: `${DOID}DOID_4`,
      branchRootName: 'disease',
      sourceId: 'DOID',
      searchDepth: 0,
      version: { id: 'hash-2025', declaredVersion: '2025-12-23' },
    },
    { sourceType: 'ontology-term', sourceId: 'http://ncit/C2926', sourceName: 'Lung Carcinoma', ontologyId: 'NCIT' },
    {
      sourceType: 'ontology-property',
      sourceId: 'http://ro/part_of',
      sourceName: 'part of',
      ontologyId: 'RO',
      propertyKind: 'object',
    },
  ],
  actions: [],
};

const answer: SearchResponse = {
  query: 'asthma',
  sources: [{ sourceSystem: 'bioportal', sourceAcronym: 'DOID', served: 'local', pinnable: false }],
  results: {
    class: {
      totalCount: 1,
      countCapped: false,
      page: 1,
      pageSize: 25,
      collection: [
        {
          type: 'class',
          sourceSystem: 'bioportal',
          sourceAcronym: 'DOID',
          termIri: `${DOID}DOID_2841`,
          termType: 'class',
          termLabel: 'asthma',
          obsolete: false,
          hasChildren: false,
          descendantCount: 0,
        },
      ],
    },
  },
};

describe('choosing a term within a field', () => {
  const client = { setBaseUrl: vi.fn(), search: vi.fn(), searchWithin: vi.fn(), hierarchy: vi.fn() };

  beforeEach(() => {
    client.search.mockReset().mockResolvedValue({ ...answer, query: 'everywhere' });
    client.searchWithin.mockReset().mockResolvedValue(answer);
    TestBed.configureTestingModule({}).overrideComponent(CedarEmbeddableTermPicker, {
      set: { providers: [{ provide: TerminologyClient, useValue: client }] },
    });
  });
  afterEach(() => TestBed.resetTestingModule());

  function setup(mode: 'term' | 'constraints', constraints: unknown = field) {
    const fixture = TestBed.createComponent(CedarEmbeddableTermPicker);
    fixture.componentRef.setInput('selectionMode', mode);
    fixture.componentRef.setInput('fieldConstraints', constraints);
    fixture.detectChanges();
    return { fixture, picker: fixture.componentInstance };
  }

  it('searches only within the constraints that hold terms', async () => {
    const { picker } = setup('term');
    await picker['run']('asthma');
    expect(client.search).not.toHaveBeenCalled();
    expect(client.searchWithin).toHaveBeenCalledOnce();
    const [query, scope] = client.searchWithin.mock.calls[0];
    expect(query.query).toBe('asthma');
    expect((scope as ControlledTermSet).constraints.map((c) => c.sourceType)).toEqual([
      'ontology-branch',
      'ontology-term',
    ]);
    expect(picker['response']()).toEqual(answer);
  });

  it('names every constraint it searches within, not the ontologies they come from', () => {
    const { fixture } = setup('term');
    fixture.detectChanges();
    const strip = (fixture.nativeElement as HTMLElement).shadowRoot!.querySelector('.narrowing')!;
    const chips = [...strip.querySelectorAll('.chip.within')].map((chip) =>
      chip.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(strip.textContent).toContain('Searching within');
    expect(chips).toHaveLength(2);
    expect(chips[0]).toContain('disease');
    expect(chips[0]).toContain('DOID');
    expect(chips[0]).toContain('DOID · 2025-12-23');
    expect(chips[1]).toContain('Lung Carcinoma');
    expect(chips[1]).toContain('NCIT');
  });

  it('shows a repeated constraint once and keeps two pins of one ontology apart', () => {
    const [branch] = field.constraints;
    const { picker } = setup('term', {
      constraints: [branch, branch, { ...branch, version: { id: 'hash-2026' } }],
      actions: [],
    });
    expect(picker['fieldScope']()?.constraints.map((c) => c.version?.id)).toEqual(['hash-2025', 'hash-2026']);
  });

  it('names the release a row was searched at from its constraints, and none where they disagree', () => {
    const { fixture, picker } = setup('term');
    expect(picker['versionOf']('DOID')).toBe('2025-12-23');
    expect(picker['versionOf']('NCIT')).toBe('latest');
    const [branch] = field.constraints;
    fixture.componentRef.setInput('fieldConstraints', {
      constraints: [branch, { ...branch, version: { id: 'hash-2026', declaredVersion: '2026-06-30' } }],
      actions: [],
    });
    expect(picker['versionOf']('DOID')).toBe('');
  });

  it('admits a term the field moves in from a source no constraint names, and no other', () => {
    const { picker } = setup('term', {
      ...field,
      actions: [
        {
          action: 'move',
          to: 0,
          termUri: 'http://loinc.org/LA1234',
          sourceUri: 'https://data.bioontology.org/ontologies/LOINC',
          source: 'https://data.bioontology.org/ontologies/LOINC',
          type: 'OntologyClass',
        },
      ],
    });
    const [hit] = answer.results.class!.collection.filter(isClassHit);
    expect(picker['unrecordable']({ ...hit, sourceAcronym: 'LOINC', termIri: 'http://loinc.org/LA1234' })).toBeNull();
    expect(picker['unrecordable']({ ...hit, sourceAcronym: 'MESH' })).toEqual({ key: 'errors.outsideFieldVocabulary' });
  });

  it('admits the values of a value set whose collection a stored constraint names by its address', () => {
    const { picker } = setup('term', {
      constraints: [
        {
          sourceType: 'value-set',
          sourceId: 'https://cadsr.nci.nih.gov/metadata/CADSR-VS/a1b2',
          sourceName: 'Yes or no',
          ontologyId: 'http://data.bioontology.org/ontologies/CEDARVS',
          ontologyName: 'CEDARVS',
        },
      ],
      actions: [],
    });
    const [hit] = answer.results.class!.collection.filter(isClassHit);
    expect(picker['unrecordable']({ ...hit, sourceAcronym: 'CEDARVS', termIri: 'http://cedarvs/yes' })).toBeNull();
  });

  it('reads the tree of a term at the release its constraint pins', () => {
    const { picker } = setup('term');
    expect(picker['hierarchyVersion']('DOID')).toBe('hash-2025');
    expect(picker['hierarchyVersion']('NCIT')).toBeUndefined();
  });

  it('offers no release to step between when a host also passes sources for older pickers', () => {
    const { fixture } = setup('term');
    fixture.componentRef.setInput('sources', [
      { sourceAcronym: 'DOID', version: { id: 'hash-2025' } },
      { sourceAcronym: 'NCIT' },
    ]);
    fixture.detectChanges();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    expect(root.querySelector('.scope-selector')).toBeNull();
    expect(root.querySelectorAll('.narrowing .chip.within')).toHaveLength(2);
  });

  it('leaves the constraints alone where the picker is not choosing one term', async () => {
    const { picker } = setup('constraints');
    await picker['run']('asthma');
    expect(client.searchWithin).not.toHaveBeenCalled();
    expect(client.search).toHaveBeenCalledOnce();
  });

  it('refuses constraints that are not a constraint set rather than searching everywhere', async () => {
    const { picker } = setup('term', { constraints: 'DOID' });
    expect(picker['configurationError']()).toEqual({ key: 'errors.fieldConstraints' });
    await picker['run']('asthma');
    expect(client.search).not.toHaveBeenCalled();
    expect(client.searchWithin).not.toHaveBeenCalled();
  });
});
