import { ConstraintMetadata } from './constraint-metadata';
import type { ClassHit, VersionInfo } from './search-types';
import { sourceSystemLabel } from './source-key';
import { Icon } from '../icon';
import { TranslatePipe } from '@ngx-translate/core';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Localizer } from '../i18n/localization';
import type { BranchOperator, ControlledTermConfig, ControlledTermSet } from './constraint-set';
import {
  constraintKind,
  constraintLabel,
  constraintUri,
  constraintAcronym,
  constraintIdentity,
} from './constraint-presentation';
import { validIri } from './constraint-validation';

/** Whatever a keyboard can reach, in the order it reaches it. */
const CONTROLS = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [tabindex="0"]';

/** Each branch operator, and the key of the words that describe it, in the order the menu offers them. */
const BRANCH_OPERATORS: readonly { value: BranchOperator; key: string; badge: string | null }[] = [
  { value: 'is-a', key: 'table.operator.isA', badge: null },
  { value: 'descendant-of', key: 'table.operator.descendantOf', badge: 'table.operatorBadge.descendantOf' },
  { value: 'descendant-leaf', key: 'table.operator.descendantLeaf', badge: 'table.operatorBadge.descendantLeaf' },
];

/** Displays a draft and emits editing intents; the picker owns application and cancellation, and their buttons. */
@Component({
  imports: [Icon, TranslatePipe, ConstraintMetadata],
  selector: 'cetp-constraint-table',
  templateUrl: './constraint-table.html',
  styleUrl: './constraint-table.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConstraintTableComponent {
  protected readonly localizer = inject(Localizer);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly set = input.required<ControlledTermSet>();
  readonly endpoint = input<string | null | undefined>();
  readonly versions = input<readonly (VersionInfo | undefined)[]>([]);
  readonly readOnly = input(false);
  /** The rows whose depth the picker refuses, so the depth field can say it is invalid. */
  readonly invalidDepths = input<ReadonlySet<number>>(new Set());
  /** The row the picker's message about the draft is about, and the message's id, to describe it. */
  readonly errorRow = input<number | null>(null);
  readonly errorId = input<string | null>(null);
  /**
   * The identities of the term constraints the picker knows to be retired, from the search hit
   * each was chosen from. The table adds those it learns of itself, from an expanded row's read.
   */
  readonly obsoleteTerms = input<ReadonlySet<string>>(new Set());
  readonly removed = output<number>();
  readonly actionRemoved = output<number>();
  readonly depthChanged = output<{ index: number; depth: number }>();
  readonly exclusionsChanged = output<{ index: number; exclusions: string[] }>();
  readonly operatorChanged = output<{ index: number; operator: BranchOperator }>();
  readonly includeInactiveChanged = output<boolean>();
  protected readonly branchOperators = BRANCH_OPERATORS;
  /** Term constraints an expanded row's read found retired, or found current, by identity. */
  private readonly resolvedObsolete = signal<ReadonlyMap<string, boolean>>(new Map());
  protected readonly exclusionErrorKey = signal<ReadonlyMap<number, string>>(new Map());
  protected readonly sourceSystemLabel = sourceSystemLabel;
  protected readonly constraintKind = constraintKind;
  protected readonly constraintLabel = constraintLabel;
  protected readonly constraintUri = constraintUri;
  protected readonly constraintAcronym = constraintAcronym;

  protected constraintSourceName(c: ControlledTermConfig): string {
    // sourceName is the label of the term or value set. ontologyName names the vocabulary.
    const name = typeof c.ontologyName === 'string' ? c.ontologyName.trim() : '';
    const acronym = constraintAcronym(c);
    if (name && name !== acronym) return name;
    if ('source' in c && typeof c.source === 'string') {
      const source = c.source.trim();
      if (source && source !== acronym && !source.includes('://')) return source;
    }
    return name || acronym;
  }

  /**
   * What keeps each row's own state with it, such as a branch's open details, when a row above it
   * is removed or moved, or its depth is edited.
   *
   * Tracked by position, removing a row opened the details of the one that took its place. Tracked
   * by what a row names, two rows naming one branch at two depths, or one property of two kinds,
   * shared a key. So each row has an id of its own, held by its constraint. Editing a depth puts a
   * new constraint in the row's place, and a constraint that takes the place of a departed row
   * naming the same thing takes over that row's id, so the row and its state stay. A host that
   * sets the whole set again keeps its rows the same way.
   *
   * The key is read from the constraint alone, because Angular keys the rows it already shows by
   * their old positions, and a key looked up by position in the new list gave an old row the key of
   * a new one.
   */
  protected rowKey(c: ControlledTermConfig): number {
    this.keyedRows();
    return this.rowIds.get(c) ?? -1;
  }

  // Use the same stable identity as @for, so expanding a row survives depth edits and reordering.
  protected readonly expandedRows = signal<ReadonlySet<number>>(new Set());

  protected collapse(event: Event, key: number, toggle: HTMLButtonElement): void {
    if (!this.expandedRows().has(key) || (event as KeyboardEvent).isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    this.toggleDetails(key);
    toggle.focus();
  }

  protected toggleDetails(key: number): void {
    const next = new Set(this.expandedRows());
    if (!next.delete(key)) next.add(key);
    this.expandedRows.set(next);
  }

  private readonly rowIds = new WeakMap<ControlledTermConfig, number>();
  private nextRowId = 0;
  private shownRows: readonly ControlledTermConfig[] = [];

  /** Gives each constraint of the set its row's id, before any row's key is read. */
  private readonly keyedRows = computed(() => {
    const rows = this.set().constraints;
    const currentSet = new Set(rows);
    const departedByName = new Map<string, Array<{ row: ControlledTermConfig; index: number }>>();
    for (const [oldIndex, gone] of this.shownRows.entries()) {
      if (currentSet.has(gone)) continue;
      const named = rowNames(gone);
      let bucket = departedByName.get(named);
      if (!bucket) {
        bucket = [];
        departedByName.set(named, bucket);
      }
      bucket.push({ row: gone, index: oldIndex });
    }

    for (const [index, row] of rows.entries()) {
      if (this.rowIds.has(row)) continue;
      let id: number | undefined;
      if (departedByName.size > 0) {
        const bucket = departedByName.get(rowNames(row));
        if (bucket && bucket.length > 0) {
          const matchPos = bucket.findIndex((entry) => entry.index === index);
          const continued = matchPos >= 0 ? bucket.splice(matchPos, 1)[0] : bucket.shift();
          if (continued !== undefined) id = this.rowIds.get(continued.row);
        }
      }
      this.rowIds.set(row, id ?? this.nextRowId++);
    }
    this.shownRows = rows;
    return rows;
  });

  protected shortHash(id: string): string {
    return id.slice(0, 12);
  }
  protected changeDepth(index: number, event: Event): void {
    if (this.readOnly()) return;
    const value = (event.target as HTMLInputElement).value;
    const depth = value.trim() === '' ? Number.NaN : Number(value);
    this.depthChanged.emit({ index, depth });
  }

  /** The operator a branch row applies, which is `is-a` where the row states none. */
  protected operatorOf(c: ControlledTermConfig): BranchOperator {
    return c.sourceType === 'ontology-branch' && c.operator !== undefined ? c.operator : 'is-a';
  }

  /** The key of the words that describe a row's operator, or of the default's where it names none the table knows. */
  protected operatorKey(c: ControlledTermConfig): string {
    const operator = this.operatorOf(c);
    return (BRANCH_OPERATORS.find((entry) => entry.value === operator) ?? BRANCH_OPERATORS[0]!).key;
  }

  /**
   * What the collapsed row says of a branch that does not accept every term under its root: a
   * scope other than the default, a depth other than the whole branch, or both. Empty otherwise.
   */
  protected branchScope(c: ControlledTermConfig): string {
    if (c.sourceType !== 'ontology-branch') return '';
    const parts: string[] = [];
    const badge = BRANCH_OPERATORS.find((entry) => entry.value === c.operator)?.badge;
    if (badge) parts.push(this.localizer.t(badge));
    if (typeof c.searchDepth === 'number' && Number.isSafeInteger(c.searchDepth) && c.searchDepth > 0)
      parts.push(this.localizer.t('table.depthBadge', { depth: c.searchDepth }));
    return parts.join(' · ');
  }

  protected changeOperator(index: number, event: Event): void {
    if (this.readOnly()) return;
    const value = (event.target as HTMLSelectElement).value;
    const operator = BRANCH_OPERATORS.find((entry) => entry.value === value)?.value;
    if (operator !== undefined) this.operatorChanged.emit({ index, operator });
  }

  protected changeIncludeInactive(event: Event): void {
    if (this.readOnly()) return;
    this.includeInactiveChanged.emit((event.target as HTMLInputElement).checked);
  }

  /**
   * Includes retired terms from the warning that says they are excluded. The warning and its button
   * leave once the set includes them, so focus moves to the checkbox that now says so.
   */
  protected enableIncludeInactive(): void {
    if (this.readOnly()) return;
    this.includeInactiveChanged.emit(true);
    this.focusAfterRender(() => this.host.nativeElement.querySelector<HTMLElement>('.include-inactive input'));
  }

  /** Records whether an expanded term row's read found its term retired. */
  protected noteResolved(c: ControlledTermConfig, hit: ClassHit): void {
    if (c.sourceType !== 'ontology-term' || hit.termIri !== c.sourceId) return;
    const identity = constraintIdentity(c);
    if (this.resolvedObsolete().get(identity) === hit.obsolete) return;
    this.resolvedObsolete.set(new Map(this.resolvedObsolete()).set(identity, hit.obsolete));
  }

  /**
   * The term constraints known to be retired. A read of the term settles it; otherwise the hit it
   * was chosen from does.
   */
  protected readonly obsoleteRows = computed(() =>
    this.set().constraints.filter((c) => {
      if (c?.sourceType !== 'ontology-term' || typeof c.sourceId !== 'string') return false;
      const identity = constraintIdentity(c);
      return this.resolvedObsolete().get(identity) ?? this.obsoleteTerms().has(identity);
    }),
  );

  /** The labels of the retired term constraints, as one list the warning names them in. */
  protected readonly obsoleteLabels = computed(() =>
    this.obsoleteRows()
      .map((c) => constraintLabel(c))
      .join(', '),
  );

  protected exclusionsOf(c: ControlledTermConfig): readonly string[] {
    if ((c.sourceType === 'ontology' || c.sourceType === 'value-set') && Array.isArray(c.exclusions)) {
      return c.exclusions;
    }
    return [];
  }

  protected addExclusion(index: number, key: number, inputEl: HTMLInputElement): void {
    if (this.readOnly()) return;
    const raw = inputEl.value.trim();
    if (!validIri(raw)) {
      this.setExclusionError(key, 'table.exclusionInvalid');
      return;
    }
    const row = this.set().constraints[index];
    if (!row || (row.sourceType !== 'ontology' && row.sourceType !== 'value-set')) return;
    const current = this.exclusionsOf(row);
    if (current.includes(raw)) {
      this.setExclusionError(key, 'table.exclusionDuplicate');
      return;
    }
    this.setExclusionError(key, null);
    inputEl.value = '';
    this.exclusionsChanged.emit({ index, exclusions: [...current, raw] });
  }

  protected removeExclusion(index: number, key: number, iri: string): void {
    if (this.readOnly()) return;
    const row = this.set().constraints[index];
    if (!row || (row.sourceType !== 'ontology' && row.sourceType !== 'value-set')) return;
    this.setExclusionError(key, null);
    this.exclusionsChanged.emit({ index, exclusions: this.exclusionsOf(row).filter((entry) => entry !== iri) });
  }

  protected clearExclusionError(key: number): void {
    if (this.exclusionErrorKey().has(key)) this.setExclusionError(key, null);
  }

  private setExclusionError(key: number, errorKey: string | null): void {
    const next = new Map(this.exclusionErrorKey());
    if (errorKey === null) next.delete(key);
    else next.set(key, errorKey);
    this.exclusionErrorKey.set(next);
  }

  /**
   * Removes a constraint, and gives focus somewhere to go.
   *
   * The pressed button leaves with its row when the row is the last one, and focus then fell to the
   * page. It moves to the nearest control that remains: the remove button now in the row's place,
   * else the one above it, else the first control after the constraints.
   */
  protected removeConstraint(index: number): void {
    this.removed.emit(index);
    this.focusAfterRender(() => {
      const table = this.host.nativeElement.querySelector('table');
      return this.nearest('.constraint-row-actions button', index) ?? (table ? this.firstAfter(table) : null);
    });
  }

  /**
   * Removes a saved action, and gives focus somewhere to go, by the same rule. The last action takes
   * the list with it, and the control above the list is the last constraint's remove button.
   */
  protected removeAction(index: number): void {
    this.actionRemoved.emit(index);
    this.focusAfterRender(
      () =>
        this.nearest('.saved-actions button', index) ??
        this.nearest('.constraint-row-actions button', Infinity) ??
        this.firstAfter(this.host.nativeElement),
    );
  }

  private focusAfterRender(target: () => HTMLElement | null): void {
    afterNextRender(() => target()?.focus(), { injector: this.injector });
  }

  /** The control at a position in a list, or the last one when the list has grown shorter than that. */
  private nearest(selector: string, index: number): HTMLElement | null {
    const controls = this.host.nativeElement.querySelectorAll<HTMLElement>(selector);
    return controls[Math.min(index, controls.length - 1)] ?? null;
  }

  /** The first control a keyboard reaches after an element, anywhere in the picker. */
  private firstAfter(element: Element): HTMLElement | null {
    const root = element.getRootNode() as ParentNode;
    return (
      [...root.querySelectorAll<HTMLElement>(CONTROLS)].find(
        (control) =>
          !element.contains(control) &&
          element.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING &&
          control.getClientRects().length > 0,
      ) ?? null
    );
  }
}

/** What a row names, less the depth and operator it edits in place. */
function rowNames(c: ControlledTermConfig): string {
  return JSON.stringify([
    c.sourceType,
    c.sourceSystem,
    constraintAcronym(c),
    constraintUri(c),
    c.version?.id,
    c.sourceType === 'ontology-term' ? c.termType : null,
    c.sourceType === 'ontology-property' ? c.propertyKind : null,
  ]);
}
