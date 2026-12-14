import { JsonSourcePolicy } from './field';
import type { ControlledTermAction, ControlledTermConfig, ControlledTermSet } from './field';
import {
  constraintDisplayLabel,
  constraintIdentifier,
  constraintSourceAcronym,
  formatVersionPin,
  sameVersionPin,
} from './value-set-workbench.model';

export type DiffCategory = 'explicit-term' | 'source' | 'action';
export type DiffChangeKind = 'added' | 'removed' | 'changed' | 'unchanged';

export interface ValueSetDiffItem {
  readonly id: string;
  readonly category: DiffCategory;
  readonly changeKind: DiffChangeKind;
  readonly sourceType: ControlledTermConfig['sourceType'] | 'action';
  readonly label: string;
  readonly identifier: string;
  readonly source: string;
  readonly pinChanged: boolean;
  readonly metadataChanged: boolean;
  readonly orderChanged: boolean;
  readonly depthChanged: boolean;
  readonly beforePin: string | null;
  readonly afterPin: string | null;
}

export interface DuplicateEntryDiagnostic {
  readonly side: 'current' | 'proposed';
  readonly category: DiffCategory;
  readonly identifier: string;
  readonly label: string;
  readonly count: number;
}

export interface ValueSetComparison {
  readonly items: readonly ValueSetDiffItem[];
  readonly changedItems: readonly ValueSetDiffItem[];
  readonly duplicates: readonly DuplicateEntryDiagnostic[];
  readonly unchangedCount: number;
  readonly hasChanges: boolean;
  readonly requiresWholeBranchEvaluation: boolean;
}

const KINDS: readonly ControlledTermConfig['sourceType'][] = [
  'ontology',
  'ontology-branch',
  'value-set',
  'ontology-term',
];

const cKey = (c: ControlledTermConfig): string =>
  c.sourceType === 'ontology'
    ? `o:${c.ontologyId || c.uri || ''}`
    : c.sourceType === 'ontology-branch'
      ? `b:${c.branchRootId}|${c.sourceId ?? c.source ?? ''}`
      : `${c.sourceType}:${c.sourceId}`;

const aKey = (a: ControlledTermAction): string => `a:${a.action}|${a.termUri}|${a.sourceUri}|${a.source}|${a.type}`;

const metaStr = (c: ControlledTermConfig): string => {
  const o: Record<string, unknown> = { ...c };
  delete o['version'];
  if (c.sourceType === 'ontology-branch') delete o['searchDepth'];
  return JsonSourcePolicy.stringify(o);
};

function idx<T>(list: readonly T[], keyOf: (x: T) => string) {
  const counts = new Map<string, number>();
  const rows = list.map((v) => {
    const b = keyOf(v);
    const n = counts.get(b) ?? 0;
    counts.set(b, n + 1);
    return { k: `${b}#${n}`, b, v };
  });
  return { rows, counts, byKey: new Map(rows.map((r) => [r.k, r.v])) };
}

function collectDups<T>(
  side: 'current' | 'proposed',
  indexed: ReturnType<typeof idx<T>>,
  desc: (x: T) => { category: DiffCategory; identifier: string; label: string },
): DuplicateEntryDiagnostic[] {
  const out: DuplicateEntryDiagnostic[] = [];
  for (const [base, count] of indexed.counts) {
    if (count > 1) {
      const sample = indexed.rows.find((r) => r.b === base)!.v;
      out.push({ side, ...desc(sample), count });
    }
  }
  return out;
}

function diffGroup<T>(
  cur: ReturnType<typeof idx<T>>,
  prop: ReturnType<typeof idx<T>>,
  mk: (id: string, kind: DiffChangeKind, orderChanged: boolean, b?: T, a?: T) => ValueSetDiffItem,
): ValueSetDiffItem[] {
  const cPos = new Map(cur.rows.filter((r) => prop.byKey.has(r.k)).map((r, i) => [r.k, i]));
  const pPos = new Map(prop.rows.filter((r) => cur.byKey.has(r.k)).map((r, i) => [r.k, i]));
  const out: ValueSetDiffItem[] = [];
  for (const r of prop.rows) {
    const b = cur.byKey.get(r.k);
    out.push(mk(r.k, b ? 'unchanged' : 'added', !!b && cPos.get(r.k) !== pPos.get(r.k), b, r.v));
  }
  for (const r of cur.rows) if (!prop.byKey.has(r.k)) out.push(mk(r.k, 'removed', false, r.v));
  return out;
}

function mergeGroup<T>(
  cur: readonly T[],
  prop: readonly T[],
  keyOf: (x: T) => string,
  ordered: ReadonlySet<string>,
  sel: ReadonlySet<string>,
): T[] {
  const c = idx(cur, keyOf),
    p = idx(prop, keyOf);
  const useProp = p.rows.some((r) => ordered.has(r.k) && sel.has(r.k));
  const [first, second] = useProp ? [p, c] : [c, p];
  const out: T[] = [];
  for (const r of first.rows) {
    const other = second.byKey.get(r.k);
    const keepFirst = useProp ? sel.has(r.k) : !sel.has(r.k);
    if (!other) {
      if (keepFirst) out.push(JsonSourcePolicy.clone(r.v));
    } else out.push(JsonSourcePolicy.clone(keepFirst ? r.v : other));
  }
  for (const r of second.rows) {
    if (!first.byKey.has(r.k) && (useProp ? !sel.has(r.k) : sel.has(r.k))) out.push(JsonSourcePolicy.clone(r.v));
  }
  return out;
}

export function compareControlledTermSets(
  current: ControlledTermSet | undefined,
  proposed: ControlledTermSet,
): ValueSetComparison {
  const cc = current?.constraints ?? [],
    ca = current?.actions ?? [],
    pc = proposed.constraints ?? [],
    pa = proposed.actions ?? [];
  const items: ValueSetDiffItem[] = [];
  const duplicates: DuplicateEntryDiagnostic[] = [];
  const dC = (c: ControlledTermConfig) => ({
    category: (c.sourceType === 'ontology-term' ? 'explicit-term' : 'source') as DiffCategory,
    identifier: constraintIdentifier(c),
    label: constraintDisplayLabel(c),
  });
  const dA = (a: ControlledTermAction) => ({
    category: 'action' as const,
    identifier: a.termUri,
    label: `${a.action} ${a.termUri}`,
  });

  for (const k of KINDS) {
    const category: DiffCategory = k === 'ontology-term' ? 'explicit-term' : 'source';
    const ci = idx(
      cc.filter((c) => c.sourceType === k),
      cKey,
    );
    const pi = idx(
      pc.filter((c) => c.sourceType === k),
      cKey,
    );
    duplicates.push(...collectDups('current', ci, dC), ...collectDups('proposed', pi, dC));
    items.push(
      ...diffGroup(ci, pi, (id, kind, orderChanged, b, a) => {
        const s = (a ?? b)!;
        const pinChanged = !!b && !!a && !sameVersionPin(b.version, a.version);
        const depthChanged =
          b?.sourceType === 'ontology-branch' &&
          a?.sourceType === 'ontology-branch' &&
          (b.searchDepth ?? 0) !== (a.searchDepth ?? 0);
        const metadataChanged = !!b && !!a && metaStr(b) !== metaStr(a);
        return {
          id,
          category,
          changeKind:
            kind === 'unchanged' && (pinChanged || depthChanged || metadataChanged || orderChanged) ? 'changed' : kind,
          sourceType: k,
          label: constraintDisplayLabel(s),
          identifier: constraintIdentifier(s),
          source: constraintSourceAcronym(s),
          pinChanged,
          metadataChanged,
          orderChanged,
          depthChanged,
          beforePin: b ? formatVersionPin(b.version) : null,
          afterPin: a ? formatVersionPin(a.version) : null,
        };
      }),
    );
  }

  const cai = idx(ca, aKey),
    pai = idx(pa, aKey);
  duplicates.push(...collectDups('current', cai, dA), ...collectDups('proposed', pai, dA));
  items.push(
    ...diffGroup(cai, pai, (id, kind, orderChanged, b, a) => {
      const s = (a ?? b)!;
      const metadataChanged = !!b && !!a && b.to !== a.to;
      return {
        id,
        category: 'action',
        changeKind: kind === 'unchanged' && (metadataChanged || orderChanged) ? 'changed' : kind,
        sourceType: 'action',
        label: `${s.action}: ${s.termUri}`,
        identifier: s.termUri,
        source: s.source,
        pinChanged: false,
        metadataChanged,
        orderChanged,
        depthChanged: false,
        beforePin: null,
        afterPin: null,
      };
    }),
  );

  const changedItems = items.filter((i) => i.changeKind !== 'unchanged');
  return {
    items,
    changedItems,
    duplicates,
    unchangedCount: items.length - changedItems.length,
    hasChanges: changedItems.length > 0,
    requiresWholeBranchEvaluation: [...cc, ...pc].some((c) => c.sourceType !== 'ontology-term'),
  };
}

export function buildSelectiveConstraintSet(
  current: ControlledTermSet | undefined,
  proposed: ControlledTermSet,
  selectedItemIds: ReadonlySet<string>,
): ControlledTermSet {
  const cc = current?.constraints ?? [],
    pc = proposed.constraints ?? [];
  const ordered = new Set(
    compareControlledTermSets(current, proposed)
      .items.filter((i) => i.orderChanged)
      .map((i) => i.id),
  );
  return {
    constraints: KINDS.flatMap((k) =>
      mergeGroup(
        cc.filter((c) => c.sourceType === k),
        pc.filter((c) => c.sourceType === k),
        cKey,
        ordered,
        selectedItemIds,
      ),
    ),
    actions: mergeGroup(current?.actions ?? [], proposed.actions ?? [], aKey, ordered, selectedItemIds),
  };
}
