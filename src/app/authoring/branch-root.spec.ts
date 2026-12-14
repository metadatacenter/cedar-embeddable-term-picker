import { describe, expect, it } from 'vitest';
import type { BranchConstraint } from './field';
import { branchRootChoices, branchRootClass } from './branch-root';
import { buildSingleBranchRootAlternative, serializePreviewConstraints } from './controlled-term-preview';

const branch: BranchConstraint = {
  sourceType: 'ontology-branch',
  sourceId: 'CL',
  branchRootId: 'urn:cl:66',
  branchRootName: 'epithelial cell',
  searchDepth: 1,
  sourceSystem: 'BioPortal',
  iri: 'urn:cl',
  links: { landingPage: 'https://example.org/cl' },
  version: { id: 'v1', declaredVersion: 'July' },
};

describe('explicit branch root', () => {
  it('uses the preview class verbatim and keeps floating sources floating', () => {
    const floating = { ...branch };
    delete floating.version;
    for (const b of [branch, floating]) {
      const set = { constraints: [b], actions: [] };
      const { term, termIndex } = branchRootChoices(set).get(0)!;
      expect(termIndex).toBeUndefined();
      expect(term).toEqual(buildSingleBranchRootAlternative(set, serializePreviewConstraints(set))!.set.constraints[1]);
      expect(term.version).toEqual(b.version);
      expect(term.links).toEqual(branch.links);
      expect(term.sourceSystem).toBe('BioPortal');
      if (!b.version) expect(term).not.toHaveProperty('version');
    }
  });

  it('matches one class across depths by identifier, source, system, type and release', () => {
    const term = branchRootClass(branch)!;
    const others = [
      { ...term, version: { id: 'v2' } },
      { ...term, sourceSystem: 'agroportal' },
      { ...term, ontologyId: 'OTHER' },
      { ...term, sourceId: 'urn:different' },
      { ...term, termType: 'Value' as const },
    ];
    const constraints = [branch, { ...branch, searchDepth: 2 }, ...others];
    const actions = [
      {
        action: 'delete',
        termUri: 'urn:other',
        sourceUri: branch.branchRootId,
        source: 'CL',
        type: 'OntologyClass' as const,
      },
    ];
    const without = branchRootChoices({ constraints, actions });
    expect(without.size).toBe(2);
    expect(without.get(0)?.termIndex).toBeUndefined();
    const withTerm = branchRootChoices({ constraints: [{ ...term, label: 'Renamed' }, ...constraints], actions });
    expect(withTerm.get(1)?.termIndex).toBe(0);
    expect(withTerm.get(2)?.termIndex).toBe(0);
  });

  it('skips incomplete branches and roots targeted by saved actions', () => {
    const choices = branchRootChoices({
      constraints: [
        branch,
        { ...branch, branchRootId: 'bad iri' },
        { ...branch, branchRootId: 'urn:other', branchRootName: ' ' },
        { ...branch, branchRootId: 'urn:other', sourceId: '' },
      ],
      actions: [
        {
          action: 'delete',
          termUri: branch.branchRootId,
          sourceUri: branch.branchRootId,
          source: 'CL',
          type: 'OntologyClass',
        },
      ],
    });
    expect(choices.size).toBe(0);
  });
});
