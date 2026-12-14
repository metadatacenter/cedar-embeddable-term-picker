import { integratedSearchRequest } from '../search/integrated-search';
import { JsonSourcePolicy } from './field';
import { trimIriInputPadding, validAbsoluteIri } from './iri-syntax';
import type { BranchConstraint, ClassConstraint, ControlledTermSet } from './field';
import type { SemanticAnswer } from './verify';

export interface SerializedVersionSpec {
  readonly id: string;
  readonly effectiveDate?: string | undefined;
  readonly declaredVersion?: string | undefined;
}

export interface SerializedConstraintBase {
  readonly uri?: string;
  readonly iri?: string;
  readonly sourceSystem?: string;
  readonly version?: SerializedVersionSpec | string;
  readonly links?: Record<string, string>;
}

export interface SerializedOntologyConstraint extends SerializedConstraintBase {
  readonly acronym: string;
  readonly name?: string;
  readonly numTerms?: number;
}

export interface SerializedBranchConstraint extends SerializedConstraintBase {
  readonly uri: string;
  readonly acronym: string;
  readonly source?: string | undefined;
  readonly name?: string;
  readonly maxDepth?: number;
}

export interface SerializedValueSetConstraint extends SerializedConstraintBase {
  readonly uri: string;
  readonly vsCollection: string;
  readonly name?: string;
  readonly numTerms?: number;
}

export interface SerializedClassConstraint extends SerializedConstraintBase {
  readonly uri: string;
  readonly prefLabel: string;
  readonly label?: string;
  readonly source: string;
  readonly type: 'OntologyClass' | 'Value';
}

export interface SerializedAction {
  readonly action: string;
  readonly termUri: string;
  readonly sourceUri?: string;
  readonly source: string;
  readonly type: 'OntologyClass' | 'Value';
  readonly to?: number;
}

export interface SerializedValueConstraints {
  readonly ontologies: readonly SerializedOntologyConstraint[];
  readonly branches: readonly SerializedBranchConstraint[];
  readonly valueSets: readonly SerializedValueSetConstraint[];
  readonly classes: readonly SerializedClassConstraint[];
  readonly actions?: readonly SerializedAction[];
  readonly requiredValue?: boolean;
  readonly recommendedValue?: boolean;
  readonly multipleChoice?: boolean;
}

export type VersionBindingMode = 'all-pinned' | 'mixed' | 'unpinned';

export interface SourceVersionContext {
  readonly kind: 'ontology' | 'branch' | 'valueSet' | 'class';
  readonly label: string;
  readonly sourceCode: string;
  readonly maxDepth?: number;
  readonly pinned: boolean;
  readonly versionId?: string;
  readonly declaredVersion?: string | undefined;
  readonly effectiveDate?: string | undefined;
}

export interface VersionContextSummary {
  readonly binding: VersionBindingMode;
  readonly sources: readonly SourceVersionContext[];
  readonly deleteActionCount: number;
  readonly moveActionCount: number;
}

export interface BranchRootAlternative {
  readonly rootIri: string;
  readonly rootLabel: string;
  readonly acronym: string;
  readonly maxDepth: number;
  readonly set: ControlledTermSet;
  readonly valueConstraints: SerializedValueConstraints;
}

export interface PreviewSampleItem {
  readonly iri: string;
  readonly prefLabel: string;
  readonly source?: string | undefined;
  readonly matchedSynonyms: readonly string[];
  readonly origin: 'returned' | 'listed';
}

export type SampleFailureReason =
  | 'pinnedVersionUnavailable'
  | 'unresolvedConstraint'
  | 'notConfigured'
  | 'httpError'
  | 'malformed'
  | 'network'
  | 'timeout';

export interface PreviewSampleState {
  readonly status: 'idle' | 'loading' | 'ready' | 'unresolved' | 'unavailable';
  readonly items: readonly PreviewSampleItem[];
  readonly offset: number;
  readonly limit: number;
  readonly totalCount: number | null;
  readonly countReliable: boolean;
  readonly countCapped: boolean;
  readonly hasMore: boolean;
  readonly pageBoundReached: boolean;
  readonly localOnly: boolean;
  readonly filtered: boolean;
  readonly reasonCode?: SampleFailureReason;
  readonly httpStatus?: number;
}

export type VerdictState = 'checking' | 'allowed' | 'excluded' | 'unresolved' | 'unavailable';

export type VerdictReason =
  | 'permitted'
  | 'excludedByAction'
  | 'outsideConstraints'
  | 'notChecked'
  | 'unresolvedSource'
  | 'invalidIri'
  | 'localUnverified'
  | 'notConfigured'
  | 'serviceUnavailable';

export interface MembershipVerdict {
  readonly iri: string;
  readonly state: VerdictState;
  readonly reasonCode?: VerdictReason;
}

/**
 * Use the same wire representation as constrained term search. Never send the host field.
 */
export function serializePreviewConstraints(set: ControlledTermSet | undefined): SerializedValueConstraints | null {
  if (!set?.constraints.length) return null;
  const constraints = set.constraints.map((c) =>
    c.sourceType === 'ontology' && !c.uri && c.ontologyId
      ? {
          ...c,
          uri: /^[a-z][a-z0-9+.-]*:/i.test(c.ontologyId)
            ? c.ontologyId
            : 'https://data.bioontology.org/ontologies/' + encodeURIComponent(c.ontologyId),
        }
      : c,
  );
  const raw = integratedSearchRequest('', { constraints, actions: set.actions }, 10, 0).valueConstraints;
  if (
    raw.classes.length + raw.branches.length + raw.ontologies.length + raw.valueSets.length !==
    set.constraints.length
  )
    return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const vc = JsonSourcePolicy.clone(raw) as Record<string, unknown>;
  delete vc['defaultValue'];
  const ontologies = asArray<SerializedOntologyConstraint>(vc['ontologies']);
  const branches = asArray<SerializedBranchConstraint>(vc['branches']);
  const valueSets = asArray<SerializedValueSetConstraint>(vc['valueSets']);
  const classes = asArray<SerializedClassConstraint>(vc['classes']);
  const actions = asArray<SerializedAction>(vc['actions']);
  if (!ontologies.length && !branches.length && !valueSets.length && !classes.length) return null;
  return {
    ontologies,
    branches,
    valueSets,
    classes,
    ...(actions.length ? { actions } : {}),
    ...(typeof vc['requiredValue'] === 'boolean' ? { requiredValue: vc['requiredValue'] } : {}),
    ...(typeof vc['recommendedValue'] === 'boolean' ? { recommendedValue: vc['recommendedValue'] } : {}),
    ...(typeof vc['multipleChoice'] === 'boolean' ? { multipleChoice: vc['multipleChoice'] } : {}),
  };
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function shortSource(source: string | undefined): string {
  if (!source) return '';
  const trimmed = source.trim();
  const slash = trimmed.lastIndexOf('/');
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
}

function trimOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Whether a version reference pins a concrete release (anything other than absent, blank, or "latest"). */
export function extractVersionBinding(version: SerializedVersionSpec | string | undefined): {
  pinned: boolean;
  versionId?: string;
  declaredVersion?: string | undefined;
  effectiveDate?: string | undefined;
} {
  if (!version) return { pinned: false };
  const id = trimOrUndefined(typeof version === 'string' ? version : version.id);
  if (!id || id.toLowerCase() === 'latest') return { pinned: false };
  if (typeof version === 'string') return { pinned: true, versionId: id };
  return {
    pinned: true,
    versionId: id,
    declaredVersion: trimOrUndefined(version.declaredVersion),
    effectiveDate: trimOrUndefined(version.effectiveDate),
  };
}

export function buildVersionContext(vc: SerializedValueConstraints): VersionContextSummary {
  const sources: SourceVersionContext[] = [];
  const push = (
    kind: SourceVersionContext['kind'],
    label: string,
    sourceCode: string,
    version: SerializedVersionSpec | string | undefined,
    maxDepth?: number,
  ) => {
    sources.push({
      kind,
      label,
      sourceCode,
      ...(maxDepth !== undefined ? { maxDepth } : {}),
      ...extractVersionBinding(version),
    });
  };
  for (const o of vc.ontologies) push('ontology', o.name?.trim() || o.acronym, o.acronym, o.version);
  for (const b of vc.branches) {
    push(
      'branch',
      b.name?.trim() || b.uri,
      b.acronym,
      b.version,
      typeof b.maxDepth === 'number' && b.maxDepth > 0 ? b.maxDepth : 0,
    );
  }
  for (const v of vc.valueSets) push('valueSet', v.name?.trim() || v.uri, shortSource(v.vsCollection), v.version);
  for (const c of vc.classes)
    push('class', c.prefLabel?.trim() || c.label?.trim() || c.uri, shortSource(c.source), c.version);

  const pinnedCount = sources.filter((entry) => entry.pinned).length;
  const binding: VersionBindingMode =
    pinnedCount === 0 ? 'unpinned' : pinnedCount === sources.length ? 'all-pinned' : 'mixed';
  const actions = vc.actions ?? [];
  return {
    binding,
    sources,
    deleteActionCount: actions.filter((action) => action.action === 'delete').length,
    moveActionCount: actions.filter((action) => action.action === 'move').length,
  };
}

/**
 * Builds the in-memory branch+root-class comparison alternative only for a single unambiguous branch.
 * Preserves version pin, depth, provenance, links and actions. Returns null whenever the field is
 * multi-source, missing required root metadata, or has an action targeting the branch root itself.
 */
export function buildSingleBranchRootAlternative(
  set: ControlledTermSet | undefined,
  captured: SerializedValueConstraints | null,
): BranchRootAlternative | null {
  if (!set || !captured) return null;
  if (set.constraints.length !== 1 || set.constraints[0]?.sourceType !== 'ontology-branch') return null;
  if (
    captured.branches.length !== 1 ||
    captured.ontologies.length !== 0 ||
    captured.valueSets.length !== 0 ||
    captured.classes.length !== 0
  ) {
    return null;
  }
  const branch: BranchConstraint = set.constraints[0];
  const serializedBranch = captured.branches[0];
  if (!serializedBranch) return null;
  const rootIri = serializedBranch.uri;
  const acronym = serializedBranch.acronym?.trim() ?? '';
  const rootLabel = serializedBranch.name?.trim() ?? '';
  if (!rootIri || !validAbsoluteIri(rootIri)) return null;
  if (!acronym || acronym !== serializedBranch.acronym || /\s/.test(acronym)) return null;
  if (!rootLabel) return null;
  if ((captured.actions ?? []).some((action) => action.termUri === rootIri)) return null;

  const rootClass: ClassConstraint = {
    sourceType: 'ontology-term',
    sourceId: rootIri,
    sourceName: serializedBranch.name!,
    label: serializedBranch.name!,
    ontologyId: acronym,
    source: acronym,
    termType: 'OntologyClass',
    ...(branch.version ? { version: { ...branch.version } } : {}),
    ...(branch.iri ? { iri: branch.iri } : {}),
    ...(branch.sourceSystem ? { sourceSystem: branch.sourceSystem } : {}),
    ...(branch.links ? { links: { ...branch.links } } : {}),
  };
  const alternativeSet: ControlledTermSet = {
    constraints: [JsonSourcePolicy.clone(branch), rootClass],
    actions: JsonSourcePolicy.clone(set.actions),
  };
  const alternativeConstraints = serializePreviewConstraints(alternativeSet);
  if (
    !alternativeConstraints ||
    alternativeConstraints.branches.length !== 1 ||
    alternativeConstraints.classes.length !== 1
  ) {
    return null;
  }
  return {
    rootIri,
    rootLabel,
    acronym,
    maxDepth:
      typeof serializedBranch.maxDepth === 'number' && serializedBranch.maxDepth > 0 ? serializedBranch.maxDepth : 0,
    set: alternativeSet,
    valueConstraints: alternativeConstraints,
  };
}

/**
 * Whether the constraint is a simple unpinned explicit class list with no actions, which can be
 * browsed and filtered locally without contacting integrated-search.
 */
export function isSimpleExplicitList(vc: SerializedValueConstraints): boolean {
  if (vc.ontologies.length || vc.branches.length || vc.valueSets.length || !vc.classes.length) return false;
  if (vc.actions?.length) return false;
  return vc.classes.every(
    (entry) =>
      !extractVersionBinding(entry.version).pinned &&
      typeof entry.uri === 'string' &&
      validAbsoluteIri(entry.uri) &&
      typeof entry.prefLabel === 'string' &&
      entry.prefLabel.trim().length > 0,
  );
}

/**
 * Mirrors `SqliteTerminologyService.integratedSearchEnumeratedClasses`: case-insensitive substring
 * match on `prefLabel`, case-insensitive sort by `prefLabel`, bounded offset paging.
 */
export function sampleSimpleExplicitList(
  vc: SerializedValueConstraints,
  query: string,
  offset: number,
  limit: number,
): PreviewSampleState {
  const identifier = query.trim();
  const normalizedQuery = identifier.toLowerCase();
  const matching = vc.classes
    .filter((entry) => entry.uri === identifier || entry.prefLabel.toLowerCase().includes(normalizedQuery))
    .sort(
      (a, b) =>
        Number(b.uri === identifier) - Number(a.uri === identifier) ||
        a.prefLabel.localeCompare(b.prefLabel, undefined, { sensitivity: 'base' }),
    );
  const safeOffset = Math.max(0, offset);
  const slice = matching.slice(safeOffset, safeOffset + limit).map((entry): PreviewSampleItem => ({
    iri: entry.uri,
    prefLabel: entry.prefLabel,
    source: shortSource(entry.source) || undefined,
    matchedSynonyms: [],
    origin: 'listed',
  }));
  return {
    status: 'ready',
    items: slice,
    offset: safeOffset,
    limit,
    totalCount: matching.length,
    countReliable: true,
    countCapped: false,
    hasMore: safeOffset + slice.length < matching.length,
    pageBoundReached: false,
    localOnly: true,
    filtered: normalizedQuery.length > 0,
  };
}

export function emptySampleState(limit: number, status: PreviewSampleState['status'] = 'idle'): PreviewSampleState {
  return {
    status,
    items: [],
    offset: 0,
    limit,
    totalCount: null,
    countReliable: false,
    countCapped: false,
    hasMore: false,
    pageBoundReached: false,
    localOnly: false,
    filtered: false,
  };
}

/** Parses a live `POST /bioportal/integrated-search` HTTP response without overclaiming counts. */
export function parseIntegratedSearchResponse(
  httpStatus: number,
  body: unknown,
  requestedOffset: number,
  requestedLimit: number,
  maxResults: number,
  filtered: boolean,
): PreviewSampleState {
  const base = { ...emptySampleState(requestedLimit), offset: requestedOffset, filtered };
  const fail = (status: 'unresolved' | 'unavailable', reasonCode: SampleFailureReason): PreviewSampleState => ({
    ...base,
    status,
    reasonCode,
    httpStatus,
  });

  if (httpStatus === 422) {
    return fail(
      'unresolved',
      readString(body, 'errorKey') === 'pinnedVersionUnavailable' ? 'pinnedVersionUnavailable' : 'unresolvedConstraint',
    );
  }
  if (httpStatus === 404) return fail('unresolved', 'unresolvedConstraint');
  if (httpStatus < 200 || httpStatus >= 300) return fail('unavailable', 'httpError');
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('unavailable', 'malformed');
  const record = body as Record<string, unknown>;
  if (!Array.isArray(record['collection'])) return fail('unavailable', 'malformed');

  const items: PreviewSampleItem[] = [];
  for (const entry of record['collection']) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return fail('unavailable', 'malformed');
    const row = entry as Record<string, unknown>;
    const iri =
      typeof row['@id'] === 'string' && row['@id'] ? row['@id'] : typeof row['id'] === 'string' ? row['id'] : '';
    if (!iri) continue;
    const prefLabel = typeof row['prefLabel'] === 'string' ? row['prefLabel'] : '';
    const source = trimOrUndefined(row['source']) ? shortSource(String(row['source'])) : undefined;
    const matchedSynonyms = Array.isArray(row['matchedSynonyms'])
      ? row['matchedSynonyms'].filter((syn): syn is string => typeof syn === 'string' && syn.trim().length > 0)
      : [];
    items.push({ iri, prefLabel, source, matchedSynonyms, origin: 'returned' });
  }

  const rawTotal = record['totalCount'];
  const parsedTotal = typeof rawTotal === 'number' && Number.isInteger(rawTotal) && rawTotal >= 0 ? rawTotal : null;
  const rawOffset = record['currentOffset'];
  const offsetMatches =
    rawOffset === undefined ||
    rawOffset === null ||
    (typeof rawOffset === 'number' && Number.isInteger(rawOffset) && rawOffset === requestedOffset);
  const countCapped = record['countCapped'] === true;
  const countReliable = offsetMatches && parsedTotal !== null && parsedTotal >= requestedOffset + items.length;
  const rawHasMore = countReliable ? requestedOffset + items.length < parsedTotal : items.length >= requestedLimit;
  const atBound = requestedOffset + requestedLimit >= maxResults;
  return {
    status: 'ready',
    items,
    offset: requestedOffset,
    limit: requestedLimit,
    totalCount: countReliable ? parsedTotal : null,
    countReliable,
    countCapped,
    hasMore: rawHasMore && !atBound,
    pageBoundReached: rawHasMore && atBound,
    localOnly: false,
    filtered,
  };
}

function readString(body: unknown, key: string): string | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** Matches `TermMembershipVerifier.verify`: a delete action without a move action excludes `iri`. */
export function isDeletedByActions(iri: string, actions: readonly SerializedAction[] | undefined): boolean {
  if (!actions?.length) return false;
  const matching = actions.filter((action) => action.termUri === iri);
  const deleted = matching.some((action) => action.action === 'delete');
  const moved = matching.some((action) => action.action === 'move');
  return deleted && !moved;
}

const UNRESOLVED_SOURCE_PATTERN = /pinned|release|absent|cannot be resolved|vocabulary identity|multiple releases/i;

export function classifyMembershipVerdict(
  iri: string,
  answer: SemanticAnswer,
  vc: SerializedValueConstraints,
): MembershipVerdict {
  if (answer.status === 'passed' && answer.code === 'controlledTermVerified') {
    return { iri, state: 'allowed', reasonCode: 'permitted' };
  }
  if (answer.status === 'failed' && answer.code === 'controlledTermMembership') {
    return {
      iri,
      state: 'excluded',
      reasonCode: isDeletedByActions(iri, vc.actions) ? 'excludedByAction' : 'outsideConstraints',
    };
  }
  if (answer.status === 'notChecked') {
    return { iri, state: 'unresolved', reasonCode: 'notChecked' };
  }
  if (UNRESOLVED_SOURCE_PATTERN.test(answer.message)) {
    return { iri, state: 'unresolved', reasonCode: 'unresolvedSource' };
  }
  return { iri, state: 'unavailable', reasonCode: 'serviceUnavailable' };
}

/**
 * Offline membership fallback for a simple explicit list when no terminology endpoint is configured.
 * Absence from the explicit list excludes the IRI; presence cannot prove vocabulary existence offline.
 */
export function evaluateOfflineExplicitListMembership(iri: string, vc: SerializedValueConstraints): MembershipVerdict {
  if (isDeletedByActions(iri, vc.actions)) {
    return { iri, state: 'excluded', reasonCode: 'excludedByAction' };
  }
  const listed = vc.classes.some((entry) => entry.uri === iri);
  if (!listed) {
    return { iri, state: 'excluded', reasonCode: 'outsideConstraints' };
  }
  return { iri, state: 'unresolved', reasonCode: 'localUnverified' };
}

export function normalizeExampleIri(raw: string): string {
  return trimIriInputPadding(raw);
}

export function isValidExampleIri(iri: string): boolean {
  return validAbsoluteIri(iri);
}
