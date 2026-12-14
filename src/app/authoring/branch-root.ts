import { constraintAcronym, constraintIdentity } from '../search/constraint-presentation';
import type { BranchConstraint, ClassConstraint, ControlledTermSet } from '../search/constraint-set';
import { validAbsoluteIri } from './iri-syntax';

/** Preview and Select must describe the same explicit class, including its release and source. */
export function branchRootClass(branch: BranchConstraint): ClassConstraint | null {
  const acronym = constraintAcronym(branch);
  const label = branch.branchRootName;
  if (typeof label !== 'string' || !label.trim() || typeof acronym !== 'string' || !acronym || /\s/.test(acronym))
    return null;
  if (typeof branch.branchRootId !== 'string' || !validAbsoluteIri(branch.branchRootId)) return null;
  return {
    sourceType: 'ontology-term',
    sourceId: branch.branchRootId,
    sourceName: label,
    label,
    ontologyId: acronym,
    source: acronym,
    termType: 'OntologyClass',
    ...(branch.version ? { version: { ...branch.version } } : {}),
    ...(branch.iri ? { iri: branch.iri } : {}),
    ...(branch.sourceSystem ? { sourceSystem: branch.sourceSystem } : {}),
    ...(branch.links ? { links: { ...branch.links } } : {}),
  };
}

export interface BranchRootChoice {
  term: ClassConstraint;
  termIndex: number | undefined;
}

/** Derive inclusion from the actual class rows. Two depths of the same branch share one class. */
export function branchRootChoices(set: ControlledTermSet): Map<number, BranchRootChoice> {
  const choices = new Map<number, BranchRootChoice>();
  const terms = new Map<string, number>();
  const targeted = new Set(set.actions.map((action) => action.termUri));
  set.constraints.forEach((c, index) => {
    if (c.sourceType === 'ontology-term') terms.set(constraintIdentity(c), index);
  });
  set.constraints.forEach((c, index) => {
    if (c.sourceType !== 'ontology-branch' || targeted.has(c.branchRootId)) return;
    const term = branchRootClass(c);
    if (term) choices.set(index, { term, termIndex: terms.get(constraintIdentity(term)) });
  });
  return choices;
}
