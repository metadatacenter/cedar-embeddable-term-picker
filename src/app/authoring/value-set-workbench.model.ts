import { allowsOptions, JsonSourcePolicy } from './field';
import { trimIriInputPadding, validAbsoluteIri } from './iri-syntax';
import type {
  BranchConstraint,
  ClassConstraint,
  ControlledTermAction,
  ControlledTermConfig,
  ControlledTermSet,
  ControlledTermVersionRef,
  Field,
} from './field';

export const WORKBENCH_LIMITS = {
  maxPasteBytes: 100_000,
  maxPasteRows: 500,
  maxImportBytes: 512_000,
  maxCellLength: 512,
  maxIriLength: 2048,
  maxUndoDepth: 30,
} as const;

export const SUPPORTED_ACTION_NAMES: ReadonlySet<string> = new Set(['delete', 'move']);
const BAD_SCHEMES = /^(?:javascript|data|vbscript|file|blob|about):/i;
// eslint-disable-next-line no-control-regex
const UNSAFE_CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/;
const FORMULA = /^(?:[=@]|[+-]\s*(?:\d|[A-Za-z_]+\s*\(|[A-Za-z]{1,3}\d+\b|cmd\b|.*\|))/i;

export type ValueSetKind = 'controlled' | 'literal' | 'unsupported';
export type WorkbenchSourceOrigin = 'current-field' | 'imported-json' | 'repository';

export interface ValueSetProvenance {
  readonly origin: WorkbenchSourceOrigin;
  readonly fieldName: string;
  readonly fieldAtId: string | null;
  readonly version: string | null;
  readonly publicationStatus: 'bibo:draft' | 'bibo:published' | null;
  readonly derivedFrom: string | null;
  readonly hasDurableProvenance: boolean;
}

export interface ValueSetWorkingCopy {
  readonly name: string;
  readonly description: string;
  readonly sourceProvenance: ValueSetProvenance;
  readonly constraints: readonly ControlledTermConfig[];
  readonly actions: readonly ControlledTermAction[];
  readonly hasPastedRows: boolean;
  readonly hasLocalEdits: boolean;
}

export const classifyFieldValueSetKind = (t: string): ValueSetKind =>
  t === 'controlledTerms' ? 'controlled' : allowsOptions(t) ? 'literal' : 'unsupported';

export const isCompatibleValueSetTarget = (a: string, b: string): boolean => {
  const k = classifyFieldValueSetKind(a);
  return k !== 'unsupported' && k === classifyFieldValueSetKind(b);
};

export const utf8ByteLength = (s: string): number => new TextEncoder().encode(s).length;
export const isFormulaLike = (s: string): boolean => FORMULA.test(s.trimStart());

export type IriValidationIssue = 'empty' | 'tooLong' | 'controlChars' | 'unsafeScheme' | 'invalidIri';

export function validateCodedTermIri(raw: string): IriValidationIssue | null {
  const v = trimIriInputPadding(raw);
  if (!v) return 'empty';
  if (v.length > WORKBENCH_LIMITS.maxIriLength) return 'tooLong';
  if (UNSAFE_CTRL.test(v)) return 'controlChars';
  if (BAD_SCHEMES.test(v)) return 'unsafeScheme';
  if (!validAbsoluteIri(v)) return 'invalidIri';
  if (/^https?:/i.test(v)) {
    try {
      return new URL(v).hostname ? null : 'invalidIri';
    } catch {
      return 'invalidIri';
    }
  }
  return /^urn:[^\s]+$/i.test(v) ? null : 'invalidIri';
}

export function validateCellText(raw: string): 'empty' | 'tooLong' | 'controlChars' | 'formulaLike' | null {
  const v = raw.trim();
  if (!v) return 'empty';
  if (v.length > WORKBENCH_LIMITS.maxCellLength) return 'tooLong';
  if (UNSAFE_CTRL.test(v)) return 'controlChars';
  return isFormulaLike(v) ? 'formulaLike' : null;
}

export const cloneConstraintSet = (set: ControlledTermSet | undefined): ControlledTermSet =>
  set
    ? JsonSourcePolicy.clone({ constraints: set.constraints ?? [], actions: set.actions ?? [] })
    : { constraints: [], actions: [] };

export function extractFieldProvenance(field: Field, origin: WorkbenchSourceOrigin): ValueSetProvenance {
  const m = field.artifact;
  const id = field.atId?.trim() || null;
  const ver = m?.version ?? null;
  const pub = m?.publicationStatus ?? null;
  const derived = m?.derivedFrom ?? null;
  const durable =
    id !== null &&
    (pub === 'bibo:published' ||
      m?.createdOn != null ||
      m?.modifiedOn != null ||
      derived !== null ||
      m?.previousVersion != null ||
      origin === 'repository' ||
      (origin === 'imported-json' && ver !== null));
  return {
    origin,
    fieldName: field.name ?? '',
    fieldAtId: id,
    version: ver,
    publicationStatus: pub,
    derivedFrom: derived,
    hasDurableProvenance: durable,
  };
}

export function createWorkingCopyFromField(
  field: Field,
  origin: WorkbenchSourceOrigin = 'current-field',
): ValueSetWorkingCopy {
  const { constraints, actions } = cloneConstraintSet(field.controlledTermConstraints);
  return {
    name: field.name ?? '',
    description: field.helpText ?? '',
    sourceProvenance: extractFieldProvenance(field, origin),
    constraints,
    actions,
    hasPastedRows: false,
    hasLocalEdits: false,
  };
}

export function findUnsupportedAction(
  actions: readonly ControlledTermAction[] | undefined,
): ControlledTermAction | null {
  for (const a of actions ?? []) {
    if (
      !a ||
      !SUPPORTED_ACTION_NAMES.has(a.action) ||
      (a.type !== 'OntologyClass' && a.type !== 'Value') ||
      typeof a.termUri !== 'string' ||
      !validAbsoluteIri(a.termUri) ||
      (a.action === 'move' && a.to !== undefined && (!Number.isInteger(a.to) || a.to < 0))
    ) {
      return a;
    }
  }
  return null;
}

export const constraintDisplayLabel = (c: ControlledTermConfig): string =>
  c.sourceType === 'ontology-term'
    ? c.label || c.sourceName || c.sourceId
    : c.sourceType === 'ontology-branch'
      ? c.branchRootName || c.branchRootId
      : c.sourceType === 'ontology'
        ? c.ontologyName || c.ontologyId
        : c.sourceName || c.sourceId;

export const constraintIdentifier = (c: ControlledTermConfig): string =>
  c.sourceType === 'ontology-branch'
    ? c.branchRootId
    : c.sourceType === 'ontology'
      ? c.uri || c.ontologyId
      : c.sourceId;

export const constraintSourceAcronym = (c: ControlledTermConfig): string =>
  c.sourceType === 'ontology-term'
    ? c.source || c.ontologyId || ''
    : c.sourceType === 'ontology-branch'
      ? c.sourceId || c.source || ''
      : c.ontologyId || '';

export function formatVersionPin(v: ControlledTermVersionRef | undefined): string | null {
  if (!v?.id) return null;
  const out = [v.declaredVersion, v.effectiveDate !== v.declaredVersion ? v.effectiveDate : ''].filter(Boolean);
  out.push(v.id.length > 16 ? `${v.id.slice(0, 16)}…` : v.id);
  return out.join(' · ');
}

export const sameVersionPin = (a?: ControlledTermVersionRef, b?: ControlledTermVersionRef): boolean =>
  (!a && !b) ||
  (!!a &&
    !!b &&
    a.id === b.id &&
    (a.effectiveDate ?? undefined) === (b.effectiveDate ?? undefined) &&
    (a.declaredVersion ?? undefined) === (b.declaredVersion ?? undefined));

export function createExplicitTermConstraint(p: {
  label: string;
  iri: string;
  source: string;
  termType?: 'OntologyClass' | 'Value';
}): ClassConstraint {
  const label = p.label.trim();
  const source = p.source.trim();
  return {
    sourceType: 'ontology-term',
    sourceId: trimIriInputPadding(p.iri),
    label,
    sourceName: label,
    ontologyId: source,
    source,
    termType: p.termType ?? 'OntologyClass',
  };
}

export const isExplicitTerm = (c: ControlledTermConfig): c is ClassConstraint => c.sourceType === 'ontology-term';
export const isBranchConstraint = (c: ControlledTermConfig): c is BranchConstraint =>
  c.sourceType === 'ontology-branch';
