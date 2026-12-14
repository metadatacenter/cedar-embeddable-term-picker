import { describe, expect, it } from 'vitest';
import type { CetpFieldCodec } from '../cetp-public-api';

import type { ControlledTermSet, Field } from './field';
import { buildSelectiveConstraintSet, compareControlledTermSets } from './value-set-workbench.diff';
import {
  WORKBENCH_LIMITS,
  classifyFieldValueSetKind,
  createWorkingCopyFromField,
  extractFieldProvenance,
  findUnsupportedAction,
  isCompatibleValueSetTarget,
  isFormulaLike,
  validateCodedTermIri,
} from './value-set-workbench.model';
import { parseCodedTermPaste, parseLiteralListPaste } from './value-set-workbench.paste';
import { exportWorkingCopyAsDraftField, importStandaloneControlledField } from './value-set-workbench.serialization';

// The host adapter is tested with the real strict reader and schema validator in the CED integration suite.
function fieldToJson(field: Field): Record<string, unknown> {
  return {
    '@type': 'https://schema.metadatacenter.org/core/TemplateField',
    field,
    _valueConstraints: field.controlledTermConstraints,
  };
}
function readField(text: string): Field {
  return JSON.parse(text).field;
}
const codec: CetpFieldCodec = {
  read: (json) => JSON.parse(json).field,
  write: ({ name, description, derivedFrom, constraints }) => ({
    ...fieldToJson({
      id: 0,
      name,
      helpText: description,
      type: 'controlledTerms',
      controlledTermConstraints: constraints,
      defaultValue: { kind: 'none' },
    }),
    ...(derivedFrom ? { 'pav:derivedFrom': derivedFrom } : {}),
  }),
};

function makeStandaloneControlledFieldJson(overrides: Partial<Field> = {}): Record<string, unknown> {
  const field: Field = {
    id: 1,
    atId: 'https://repo.metadatacenter.org/template-fields/11111111-1111-4111-8111-111111111111',
    type: 'controlledTerms',
    name: 'Reusable Disease Set',
    helpText: 'Curated diseases for clinical trials',
    defaultValue: { kind: 'none' },
    controlledTermConstraints: {
      constraints: [
        {
          sourceType: 'ontology',
          ontologyId: 'DOID',
          ontologyName: 'Human Disease Ontology',
          uri: 'https://data.bioontology.org/ontologies/DOID',
          version: {
            id: 'sha256:doid-v1',
            effectiveDate: '2026-01-15',
            declaredVersion: '2026-01-15',
          },
        },
        {
          sourceType: 'ontology-branch',
          branchRootId: 'http://purl.obolibrary.org/obo/DOID_162',
          branchRootName: 'cancer',
          sourceId: 'DOID',
          source: 'DOID',
          searchDepth: 2,
          version: {
            id: 'sha256:branch-v1',
            effectiveDate: '2026-02-01',
            declaredVersion: '2026-02-01',
          },
        },
        {
          sourceType: 'value-set',
          sourceId: 'https://example.org/vs/trial-diseases',
          sourceName: 'Trial Diseases',
          ontologyId: 'CEDARVS',
          numTerms: 12,
        },
        {
          sourceType: 'ontology-term',
          sourceId: 'http://purl.obolibrary.org/obo/DOID_1909',
          label: 'melanoma',
          sourceName: 'melanoma',
          ontologyId: 'DOID',
          source: 'DOID',
          termType: 'OntologyClass',
          version: {
            id: 'sha256:term-v1',
            effectiveDate: '2026-02-01',
            declaredVersion: '2026-02-01',
          },
        },
      ],
      actions: [
        {
          action: 'delete',
          termUri: 'http://purl.obolibrary.org/obo/DOID_0050686',
          sourceUri: 'http://purl.obolibrary.org/obo/DOID_162',
          source: 'DOID',
          type: 'OntologyClass',
        },
        {
          action: 'move',
          termUri: 'http://purl.obolibrary.org/obo/DOID_1909',
          sourceUri: 'https://data.bioontology.org/ontologies/DOID',
          source: 'DOID',
          type: 'OntologyClass',
          to: 0,
        },
      ],
    },
    artifact: {
      version: '1.2.0',
      publicationStatus: 'bibo:published',
      createdOn: '2026-01-10T00:00:00Z',
      modifiedOn: '2026-02-10T00:00:00Z',
      derivedFrom: null,
      previousVersion: null,
    },
    ...overrides,
  };
  return fieldToJson(field) as Record<string, unknown>;
}

describe('value-set-workbench model and validation', () => {
  it('keeps controlled-term fields, literal choice lists, and unsupported field types strictly separate', () => {
    expect(classifyFieldValueSetKind('controlledTerms')).toBe('controlled');
    expect(classifyFieldValueSetKind('multipleChoice')).toBe('literal');
    expect(classifyFieldValueSetKind('checkboxes')).toBe('literal');
    expect(classifyFieldValueSetKind('singleChoiceList')).toBe('literal');
    expect(classifyFieldValueSetKind('multipleChoiceList')).toBe('literal');
    expect(classifyFieldValueSetKind('text')).toBe('unsupported');
    expect(classifyFieldValueSetKind('number')).toBe('unsupported');

    expect(isCompatibleValueSetTarget('controlledTerms', 'controlledTerms')).toBe(true);
    expect(isCompatibleValueSetTarget('multipleChoice', 'singleChoiceList')).toBe(true);
    expect(isCompatibleValueSetTarget('multipleChoice', 'controlledTerms')).toBe(false);
    expect(isCompatibleValueSetTarget('controlledTerms', 'multipleChoice')).toBe(false);
    expect(isCompatibleValueSetTarget('text', 'controlledTerms')).toBe(false);
  });

  it('validates coded term IRIs strictly and rejects unsafe schemes, CURIEs, and control chars', () => {
    expect(validateCodedTermIri('http://purl.obolibrary.org/obo/DOID_162')).toBeNull();
    expect(validateCodedTermIri('https://example.org/vocab/café')).toBeNull();
    expect(validateCodedTermIri('urn:cedar:term:1')).toBeNull();

    expect(validateCodedTermIri('')).toBe('empty');
    expect(validateCodedTermIri('javascript:alert(1)')).toBe('unsafeScheme');
    expect(validateCodedTermIri('DATA:text/html,<script>alert(1)</script>')).toBe('unsafeScheme');
    expect(validateCodedTermIri('file:///etc/passwd')).toBe('unsafeScheme');
    expect(validateCodedTermIri('DOID:162')).toBe('invalidIri');
    expect(validateCodedTermIri('/relative/path')).toBe('invalidIri');
    expect(validateCodedTermIri('https://')).toBe('invalidIri');
    expect(validateCodedTermIri('https://example.org/\u202Eterm')).toBe('controlChars');
    expect(validateCodedTermIri(`https://example.org/${'a'.repeat(WORKBENCH_LIMITS.maxIriLength)}`)).toBe('tooLong');
  });

  it('flags spreadsheet formula-like inputs while permitting legitimate biomedical Unicode labels', () => {
    expect(isFormulaLike('=SUM(1,2)')).toBe(true);
    expect(isFormulaLike('=HYPERLINK("https://evil.test","click")')).toBe(true);
    expect(isFormulaLike("=cmd|' /C calc'!A0")).toBe(true);
    expect(isFormulaLike('@SUM(A1:A2)')).toBe(true);
    expect(isFormulaLike('+1+1')).toBe(true);
    expect(isFormulaLike('-2+3')).toBe(true);
    expect(isFormulaLike('+A1')).toBe(true);

    expect(isFormulaLike('β-catenin')).toBe(false);
    expect(isFormulaLike('+ssRNA virus')).toBe(false);
    expect(isFormulaLike('Café (naïve)')).toBe(false);
    expect(isFormulaLike('Rák')).toBe(false);
    expect(isFormulaLike('細胞')).toBe(false);
  });

  it('distinguishes durable repository provenance from local unsaved fields', () => {
    const localField: Field = {
      id: 1,
      atId: 'https://repo.metadatacenter.org/template-fields/local-only',
      type: 'controlledTerms',
      name: 'Local Draft',
      defaultValue: { kind: 'none' },
    };
    expect(extractFieldProvenance(localField, 'current-field').hasDurableProvenance).toBe(false);

    const published = readField(JSON.stringify(makeStandaloneControlledFieldJson()));
    const provenance = extractFieldProvenance(published, 'imported-json');
    expect(provenance.hasDurableProvenance).toBe(true);
    expect(provenance.version).toBe('1.2.0');
    expect(provenance.publicationStatus).toBe('bibo:published');
  });

  it('detects unsupported actions explicitly', () => {
    expect(
      findUnsupportedAction([
        { action: 'delete', termUri: 'urn:a', sourceUri: 'urn:s', source: 'DOID', type: 'OntologyClass' },
        { action: 'move', termUri: 'urn:b', sourceUri: 'urn:s', source: 'DOID', type: 'OntologyClass', to: 0 },
      ]),
    ).toBeNull();
    expect(
      findUnsupportedAction([
        { action: 'replace', termUri: 'urn:a', sourceUri: 'urn:s', source: 'DOID', type: 'OntologyClass' },
      ]),
    ).not.toBeNull();
  });
});

describe('bounded local paste parsing', () => {
  it('parses TSV/CSV/pipe coded lists with headers, Unicode, and optional default source', () => {
    const tsv = [
      'Label\tIRI\tSource\tType',
      'β-catenin\thttps://example.org/obo/PR_000001\tPR\tOntologyClass',
      'Életkor (Rák)\thttps://example.org/vocab/café\tDOID\tValue',
    ].join('\n');
    const result = parseCodedTermPaste(tsv);
    expect(result.fatalError).toBeNull();
    expect(result.headerDetected).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.duplicates).toEqual([]);
    expect(result.validRows.map((row) => row.constraint)).toEqual([
      {
        sourceType: 'ontology-term',
        sourceId: 'https://example.org/obo/PR_000001',
        label: 'β-catenin',
        sourceName: 'β-catenin',
        ontologyId: 'PR',
        source: 'PR',
        termType: 'OntologyClass',
      },
      {
        sourceType: 'ontology-term',
        sourceId: 'https://example.org/vocab/café',
        label: 'Életkor (Rák)',
        sourceName: 'Életkor (Rák)',
        ontologyId: 'DOID',
        source: 'DOID',
        termType: 'Value',
      },
    ]);

    const csvWithDefaultSource = '"Asthma, allergic",http://purl.obolibrary.org/obo/DOID_9415';
    const csvResult = parseCodedTermPaste(csvWithDefaultSource, { defaultSource: 'DOID' });
    expect(csvResult.fatalError).toBeNull();
    expect(csvResult.validRows).toHaveLength(1);
    expect(csvResult.validRows[0]!.constraint.label).toBe('Asthma, allergic');
    expect(csvResult.validRows[0]!.constraint.source).toBe('DOID');
  });

  it('rejects plain literal lists without heuristic IRI conversion', () => {
    const result = parseCodedTermPaste('Cancer\nMelanoma\nLeukemia');
    expect(result.fatalError).toBe('literalListNotAllowed');
    expect(result.validRows).toEqual([]);
    expect(result.errors).toHaveLength(3);
    expect(result.errors.every((e) => e.code === 'missingIri')).toBe(true);
  });

  it('handles duplicates, conflicting duplicates, already-present IRIs, formulas, unsafe schemes, and hostile HTML safely', () => {
    const existing = [
      {
        sourceType: 'ontology-term' as const,
        sourceId: 'https://example.org/term/existing',
        label: 'Existing',
        sourceName: 'Existing',
        ontologyId: 'DOID',
        source: 'DOID',
        termType: 'OntologyClass' as const,
      },
    ];
    const input = [
      'Cancer\thttp://purl.obolibrary.org/obo/DOID_162\tDOID',
      'Cancer\thttp://purl.obolibrary.org/obo/DOID_162\tDOID', // exact duplicate
      'Tumor\thttp://purl.obolibrary.org/obo/DOID_162\tDOID', // conflicting duplicate
      'Existing\thttps://example.org/term/existing\tDOID', // already in working copy
      '=HYPERLINK("https://evil.test","x")\thttps://example.org/term/formula\tDOID',
      'XSS <img src=x onerror=alert(1)>\thttps://example.org/term/html\tDOID',
      'Bad scheme\tjavascript:alert(1)\tDOID',
      'CURIE only\tDOID:162\tDOID',
      'Missing source\thttps://example.org/term/nosrc\t',
    ].join('\n');

    const result = parseCodedTermPaste(input, { existingConstraints: existing });
    expect(result.fatalError).toBeNull();
    // Cancer + inert plain-text HTML label are the only two valid coded rows
    expect(result.validRows.map((r) => r.constraint.sourceId)).toEqual([
      'http://purl.obolibrary.org/obo/DOID_162',
      'https://example.org/term/html',
    ]);
    expect(result.validRows[1]!.constraint.label).toBe('XSS <img src=x onerror=alert(1)>');
    expect(result.duplicates.map((d) => [d.line, d.code])).toEqual([
      [2, 'duplicateInPaste'],
      [4, 'alreadyInWorkingCopy'],
    ]);
    expect(result.errors.map((e) => [e.line, e.code])).toEqual([
      [3, 'conflictingDuplicate'],
      [5, 'formulaLike'],
      [7, 'unsafeScheme'],
      [8, 'invalidIri'],
      [9, 'missingSource'],
    ]);
  });

  it('rejects hostile oversized pastes by byte limit and by row limit', () => {
    const hugeBytes = 'a'.repeat(WORKBENCH_LIMITS.maxPasteBytes + 10);
    expect(parseCodedTermPaste(hugeBytes).fatalError).toBe('tooLarge');

    const tooManyRows = Array.from(
      { length: WORKBENCH_LIMITS.maxPasteRows + 5 },
      (_, i) => `Term ${i}\thttps://example.org/t/${i}\tDOID`,
    ).join('\n');
    expect(parseCodedTermPaste(tooManyRows).fatalError).toBe('tooManyRows');
  });

  it('keeps literal list paste strictly separate and enforces bounds and safety rules', () => {
    const res = parseLiteralListPaste('Red\nGreen\nRed\n=SUM(1,2)\nBlue', ['Blue']);
    expect(res.fatalError).toBeNull();
    expect(res.validLabels).toEqual(['Red', 'Green']);
    expect(res.duplicates).toEqual([
      { line: 3, label: 'Red' },
      { line: 5, label: 'Blue' },
    ]);
    expect(res.errors.map((e) => [e.line, e.code])).toEqual([[4, 'formulaLike']]);
  });
});

describe('deterministic comparison and selective apply', () => {
  it('reports changed pinned release, duplicate entries, metadata/order changes, and whole-branch evaluation need', () => {
    const current: ControlledTermSet = {
      constraints: [
        {
          sourceType: 'ontology-branch',
          branchRootId: 'http://purl.obolibrary.org/obo/DOID_162',
          branchRootName: 'cancer',
          sourceId: 'DOID',
          source: 'DOID',
          searchDepth: 0,
          version: { id: 'sha256:old-release', effectiveDate: '2026-01-01', declaredVersion: '2026-01-01' },
        },
        {
          sourceType: 'ontology-term',
          sourceId: 'https://example.org/t/1',
          label: 'Alpha',
          sourceName: 'Alpha',
          ontologyId: 'DOID',
          source: 'DOID',
          termType: 'OntologyClass',
        },
        {
          sourceType: 'ontology-term',
          sourceId: 'https://example.org/t/2',
          label: 'Beta',
          sourceName: 'Beta',
          ontologyId: 'DOID',
          source: 'DOID',
          termType: 'OntologyClass',
        },
      ],
      actions: [],
    };

    const proposed: ControlledTermSet = {
      constraints: [
        {
          sourceType: 'ontology-branch',
          branchRootId: 'http://purl.obolibrary.org/obo/DOID_162',
          branchRootName: 'cancer',
          sourceId: 'DOID',
          source: 'DOID',
          searchDepth: 0,
          version: { id: 'sha256:new-release', effectiveDate: '2026-06-01', declaredVersion: '2026-06-01' },
        },
        {
          sourceType: 'ontology-term',
          sourceId: 'https://example.org/t/2',
          label: 'Beta',
          sourceName: 'Beta',
          ontologyId: 'DOID',
          source: 'DOID',
          termType: 'OntologyClass',
        },
        {
          sourceType: 'ontology-term',
          sourceId: 'https://example.org/t/1',
          label: 'Alpha revised',
          sourceName: 'Alpha revised',
          ontologyId: 'DOID',
          source: 'DOID',
          termType: 'OntologyClass',
        },
        // Duplicate explicit term in proposed definition
        {
          sourceType: 'ontology-term',
          sourceId: 'https://example.org/t/1',
          label: 'Alpha revised',
          sourceName: 'Alpha revised',
          ontologyId: 'DOID',
          source: 'DOID',
          termType: 'OntologyClass',
        },
        {
          sourceType: 'ontology-term',
          sourceId: 'https://example.org/t/3',
          label: 'Gamma',
          sourceName: 'Gamma',
          ontologyId: 'DOID',
          source: 'DOID',
          termType: 'OntologyClass',
        },
      ],
      actions: [],
    };

    const diff = compareControlledTermSets(current, proposed);
    expect(diff.hasChanges).toBe(true);
    expect(diff.changedItems.filter((i) => i.pinChanged)).toHaveLength(1);
    expect(diff.requiresWholeBranchEvaluation).toBe(true);
    expect(diff.duplicates).toEqual([
      {
        side: 'proposed',
        category: 'explicit-term',
        identifier: 'https://example.org/t/1',
        label: 'Alpha revised',
        count: 2,
      },
    ]);

    const branchItem = diff.changedItems.find((item) => item.sourceType === 'ontology-branch')!;
    expect(branchItem.pinChanged).toBe(true);
    expect(branchItem.beforePin).toContain('2026-01-01');
    expect(branchItem.afterPin).toContain('2026-06-01');

    // Select ONLY Gamma addition — leaving the branch pinned at old-release and skipping the duplicate!
    const gammaItem = diff.changedItems.find((item) => item.identifier === 'https://example.org/t/3')!;
    const selective = buildSelectiveConstraintSet(current, proposed, new Set([gammaItem.id]));
    const branchAfter = selective.constraints.find((c) => c.sourceType === 'ontology-branch')!;
    expect(branchAfter.version?.id).toBe('sha256:old-release');
    expect(selective.constraints.filter((c) => c.sourceType === 'ontology-term').map((c) => c.sourceId)).toEqual([
      'https://example.org/t/1',
      'https://example.org/t/2',
      'https://example.org/t/3',
    ]);
  });

  it('sets requiresWholeBranchEvaluation false when both sides contain only explicit terms', () => {
    const current: ControlledTermSet = { constraints: [], actions: [] };
    const proposed: ControlledTermSet = {
      constraints: [
        {
          sourceType: 'ontology-term',
          sourceId: 'https://example.org/t/1',
          label: 'Alpha',
          sourceName: 'Alpha',
          ontologyId: 'DOID',
          source: 'DOID',
          termType: 'OntologyClass',
        },
      ],
      actions: [],
    };
    const diff = compareControlledTermSets(current, proposed);
    expect(diff.requiresWholeBranchEvaluation).toBe(false);
    expect(diff.changedItems.filter((i) => i.category === 'explicit-term' && i.changeKind === 'added')).toHaveLength(1);
  });
});

describe('standalone CEDAR field JSON round-trip and import/export boundaries', () => {
  it('round-trips a mixed standalone controlled-term field with pins, actions, and provenance through the field codec', () => {
    const sourceJson = makeStandaloneControlledFieldJson();
    const imported = importStandaloneControlledField(JSON.stringify(sourceJson), codec, 'imported-json');
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.workingCopy.sourceProvenance.hasDurableProvenance).toBe(true);
    expect(imported.workingCopy.sourceProvenance.fieldAtId).toBe(
      'https://repo.metadatacenter.org/template-fields/11111111-1111-4111-8111-111111111111',
    );
    expect(imported.workingCopy.constraints).toHaveLength(4);
    expect(imported.workingCopy.actions).toHaveLength(2);

    const exported = exportWorkingCopyAsDraftField(imported.workingCopy, codec);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    expect(exported.artifact['pav:derivedFrom']).toBe(
      'https://repo.metadatacenter.org/template-fields/11111111-1111-4111-8111-111111111111',
    );
    const reread = readField(exported.jsonText);
    expect(reread.type).toBe('controlledTerms');
    expect(reread.atId).toBeUndefined();
    expect(reread.controlledTermConstraints).toEqual(imported.field.controlledTermConstraints);
  });

  it('does not bind a fake permanent @id when importing a field without @id and exports without derivedFrom', () => {
    const noIdJson = makeStandaloneControlledFieldJson({
      atId: undefined,
      artifact: undefined,
    });
    delete noIdJson['@id'];
    const imported = importStandaloneControlledField(JSON.stringify(noIdJson), codec);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.workingCopy.sourceProvenance.fieldAtId).toBeNull();
    expect(imported.workingCopy.sourceProvenance.hasDurableProvenance).toBe(false);

    const exported = exportWorkingCopyAsDraftField(imported.workingCopy, codec);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.artifact['@id']).toBeUndefined();
    expect(exported.artifact['pav:derivedFrom']).toBeUndefined();
  });

  it('explicitly rejects unsupported actions, literal choice fields, non-controlled fields, non-field artifacts, and oversized JSON', () => {
    // Unsupported action
    const withBadAction = makeStandaloneControlledFieldJson();
    (withBadAction['_valueConstraints'] as Record<string, unknown>)['actions'] = [
      {
        action: 'replace',
        termUri: 'http://purl.obolibrary.org/obo/DOID_162',
        sourceUri: 'https://data.bioontology.org/ontologies/DOID',
        source: 'DOID',
        type: 'OntologyClass',
      },
    ];
    const badActionRes = importStandaloneControlledField(JSON.stringify(withBadAction), codec);
    expect(badActionRes).toEqual({ ok: false, code: 'unsupportedAction', detail: 'replace' });

    // Literal choice field — strictly separate, never converted!
    const literalFieldJson = fieldToJson({
      id: 2,
      type: 'multipleChoice',
      name: 'Severity',
      defaultValue: { kind: 'none' },
    });
    const literalRes = importStandaloneControlledField(JSON.stringify(literalFieldJson), codec);
    expect(literalRes).toEqual({ ok: false, code: 'incompatibleLiteralField', detail: 'multipleChoice' });

    // Plain text field
    const textFieldJson = fieldToJson({
      id: 3,
      type: 'text',
      name: 'Notes',
      defaultValue: { kind: 'none' },
    });
    expect(importStandaloneControlledField(JSON.stringify(textFieldJson), codec)).toEqual({
      ok: false,
      code: 'incompatibleFieldType',
      detail: 'text',
    });

    // Non-field artifact (template)
    expect(
      importStandaloneControlledField(
        JSON.stringify({ '@type': 'https://schema.metadatacenter.org/core/Template', 'schema:name': 'T' }),
        codec,
      ),
    ).toEqual({ ok: false, code: 'notStandaloneField' });

    // Oversized import
    expect(importStandaloneControlledField(' '.repeat(WORKBENCH_LIMITS.maxImportBytes + 10), codec)).toEqual({
      ok: false,
      code: 'empty',
    });
    expect(importStandaloneControlledField(`{"a":"${'x'.repeat(WORKBENCH_LIMITS.maxImportBytes)}"}`, codec)).toEqual({
      ok: false,
      code: 'tooLarge',
    });
  });

  it('refuses exporting a working copy whose draft name is blank', () => {
    const emptyNameCopy = createWorkingCopyFromField({
      id: 1,
      type: 'controlledTerms',
      name: '   ',
      defaultValue: { kind: 'none' },
    });
    expect(exportWorkingCopyAsDraftField(emptyNameCopy, codec)).toEqual({ ok: false, code: 'nameRequired' });
  });
});
