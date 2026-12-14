import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type { CetpFieldCodec, CetpFieldSource, CetpFieldResult } from '../cetp-public-api';
import { JsonSourcePolicy } from 'cedar-model-typescript-library/policy';
import type { ControlledTermConfig, ControlledTermSet, Field } from './field';
import { Localizer } from '../i18n/localization';
import { buildSelectiveConstraintSet, compareControlledTermSets, ValueSetComparison } from './value-set-workbench.diff';
import {
  WORKBENCH_LIMITS,
  ValueSetWorkingCopy,
  createWorkingCopyFromField,
  findUnsupportedAction,
  isExplicitTerm,
  validateCellText,
} from './value-set-workbench.model';
import { CodedPasteResult, parseCodedTermPaste } from './value-set-workbench.paste';
import {
  DraftExportResult,
  ImportFailureCode,
  exportWorkingCopyAsDraftField,
  importStandaloneControlledField,
} from './value-set-workbench.serialization';

/** Component-scoped Value Set Workbench coordinator (isolated working copy; zero browser storage). */
@Injectable()
export class ValueSetWorkbenchService {
  private readonly i18n = inject(Localizer);
  readonly codec = signal<CetpFieldCodec | undefined>(undefined);
  readonly repository = signal<CetpFieldSource | undefined>(undefined);
  readonly liveTargetField = signal<Field | null>(null);
  private readonly copySig = signal<ValueSetWorkingCopy | null>(null);
  private readonly hist = signal<readonly ValueSetWorkingCopy[]>([]);
  private readonly selSig = signal<ReadonlySet<string>>(new Set());
  readonly isOpen = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly importError = signal<string | null>(null);
  readonly exportResult = signal<DraftExportResult | null>(null);
  readonly pasteReview = signal<CodedPasteResult | null>(null);
  readonly repoBusy = signal(false);
  readonly repoError = signal<string | null>(null);
  readonly repoResults = signal<readonly CetpFieldResult[]>([]);

  private ctrl: AbortController | null = null;
  private tok = 0;
  readonly workingCopy = this.copySig.asReadonly();
  readonly selectedIds = this.selSig.asReadonly();
  readonly canUndoDraft = computed(() => this.hist().length > 0);
  readonly canSearchRepository = computed(() => !!this.repository());
  readonly hostSupportsOpen = computed(() => !!this.repository()?.open);
  readonly comparison = computed<ValueSetComparison | null>(() => {
    const c = this.copySig();
    const live = this.liveTargetField();
    return c && live
      ? compareControlledTermSets(live.controlledTermConstraints, {
          constraints: [...c.constraints],
          actions: [...c.actions],
        })
      : null;
  });

  readonly selectedChangeCount = computed(() => {
    const d = this.comparison();
    const s = this.selSig();
    return d ? d.changedItems.filter((i) => s.has(i.id)).length : 0;
  });

  readonly canApply = computed(() => this.isOpen() && this.selectedChangeCount() > 0);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.abort());
  }

  open(field: Field, repository?: CetpFieldSource, codec?: CetpFieldCodec): void {
    this.abort();
    this.codec.set(codec);
    this.repository.set(repository);
    this.liveTargetField.set(field);
    this.copySig.set(createWorkingCopyFromField(field, 'current-field'));
    this.clearUi(true);
    this.isOpen.set(true);
  }

  resetToCurrentField(): void {
    const live = this.liveTargetField();
    if (!live) return;
    this.abort();
    this.copySig.set(createWorkingCopyFromField(live, 'current-field'));
    this.clearUi(false);
  }

  updateWorkingCopyMetadata(changes: { name?: string; description?: string }): void {
    const c = this.copySig();
    if (!c) return;
    this.abort();
    this.copySig.set({ ...c, name: changes.name ?? c.name, description: changes.description ?? c.description });
    this.exportResult.set(null);
  }

  /** A pending read belongs to one open draft and input panel. */
  discardPendingInput(): void {
    this.abort();
    this.pasteReview.set(null);
    this.importError.set(null);
  }

  async importFile(file: Pick<File, 'size' | 'text'>): Promise<boolean> {
    if (!this.isOpen()) return false;
    this.discardPendingInput();
    if (file.size > WORKBENCH_LIMITS.maxImportBytes) {
      this.importError.set(this.impErr('tooLarge'));
      return false;
    }
    const generation = this.tok;
    const revision = this.liveTargetField();
    try {
      const text = await file.text();
      return generation === this.tok && revision === this.liveTargetField() && this.importJson(text);
    } catch {
      if (generation === this.tok) this.importError.set(this.impErr('unreadableField'));
      return false;
    }
  }

  importJson(rawText: string): boolean {
    if (!this.isOpen()) return false;
    this.abort();
    this.errorMessage.set(null);
    const res = importStandaloneControlledField(rawText, this.codec(), 'imported-json');
    if (!res.ok) {
      this.importError.set(this.impErr(res.code, res.detail));
      return false;
    }
    this.pushCopy(res.workingCopy);
    this.importError.set(null);
    this.pasteReview.set(null);
    return true;
  }

  searchRepository(query: string): Promise<void> {
    return this.runRepo(
      (s, sig) => s.search(query.trim(), { signal: sig }),
      (r) => this.repoResults.set((r?.results ?? []).filter((x) => x.type === 'field')),
      () => {
        this.repoError.set(this.impErr('unreadableField'));
        this.repoResults.set([]);
      },
    );
  }

  importRepositoryField(item: CetpFieldResult): Promise<boolean> {
    this.abort();
    this.errorMessage.set(null);
    this.importError.set(null);
    let ok = false;
    return this.runRepo(
      (s, sig) => s.load(item, { signal: sig }),
      (art) => {
        const res = importStandaloneControlledField(art, this.codec(), 'repository');
        if (!res.ok) this.importError.set(this.impErr(res.code, res.detail));
        else {
          this.pushCopy(res.workingCopy);
          this.pasteReview.set(null);
          ok = true;
        }
      },
      () => this.importError.set(this.impErr('unreadableField')),
    ).then(() => ok);
  }

  openSourceInHost(): boolean {
    const p = this.copySig()?.sourceProvenance;
    const fn = this.repository()?.open;
    if (!p?.hasDurableProvenance || !p.fieldAtId || !fn) return false;
    fn({ id: p.fieldAtId, type: 'field' });
    return true;
  }

  reviewCodedPaste(rawText: string, defaultSource = ''): CodedPasteResult {
    const r = parseCodedTermPaste(rawText, { defaultSource, existingConstraints: this.copySig()?.constraints ?? [] });
    this.pasteReview.set(r);
    return r;
  }

  addReviewedPasteToWorkingCopy(): number {
    const c = this.copySig();
    const r = this.pasteReview();
    if (!c || !r || r.fatalError || !r.validRows.length) return 0;
    const added = r.validRows.map((row) => JsonSourcePolicy.clone(row.constraint));
    this.editCopy({ constraints: [...c.constraints, ...added], hasPastedRows: true });
    this.pasteReview.set(null);
    return added.length;
  }

  sourceLocked(c: ControlledTermConfig): boolean {
    return !!(c.version || c.iri || c.links || c.sourceSystem || (isExplicitTerm(c) && c.ontologyName));
  }

  editExplicitTerm(index: number, patch: { label?: string; source?: string }): string | null {
    const c = this.copySig();
    const e = c?.constraints[index];
    if (!c || !e || !isExplicitTerm(e)) return null;
    const lbl = patch.label ?? e.label ?? e.sourceName ?? '';
    const src = patch.source ?? e.source ?? e.ontologyId ?? '';
    const bad =
      (patch.label !== undefined ? validateCellText(lbl) : null) ??
      (patch.source !== undefined ? validateCellText(src) : null);
    if (bad) return this.i18n.t(`valueSetWorkbench.pst.r.${bad === 'empty' ? 'req' : 'bad'}`, { line: index + 1 });
    const label = lbl.trim();
    const source = src.trim();
    // Display text is local. Never rewrite a preferred label or move a pin to another source.
    if (patch.source !== undefined && this.sourceLocked(e) && source !== (e.source ?? e.ontologyId)) {
      return this.i18n.t('valueSetWorkbench.err.boundSource');
    }
    const upd: ControlledTermConfig = {
      ...e,
      ...(patch.label !== undefined ? { label } : {}),
      ...(patch.source !== undefined ? { source, ontologyId: source } : {}),
    };
    this.editCopy({ constraints: c.constraints.map((x, i) => (i === index ? upd : x)) });
    return null;
  }

  removeConstraint(index: number): void {
    const c = this.copySig();
    if (c && index >= 0 && index < c.constraints.length) {
      this.editCopy({ constraints: c.constraints.filter((_, i) => i !== index) });
    }
  }

  canMoveWithinKind(index: number, dir: -1 | 1): boolean {
    return this.swapTarget(index, dir) >= 0;
  }

  moveConstraintWithinKind(index: number, dir: -1 | 1): void {
    const c = this.copySig();
    const swap = this.swapTarget(index, dir);
    if (!c || swap < 0) return;
    const next = [...c.constraints];
    [next[index], next[swap]] = [next[swap]!, next[index]!];
    this.editCopy({ constraints: next });
  }

  removeAction(index: number): void {
    const c = this.copySig();
    if (c && index >= 0 && index < c.actions.length) {
      this.editCopy({ actions: c.actions.filter((_, i) => i !== index) });
    }
  }

  undoDraft(): boolean {
    const h = this.hist();
    if (!h.length) return false;
    this.abort();
    this.errorMessage.set(null);
    this.hist.set(h.slice(0, -1));
    this.pasteReview.set(null);
    this.copySig.set(h[h.length - 1]!);
    this.exportResult.set(null);
    this.syncSel();
    return true;
  }

  toggleDiffItem(id: string): void {
    this.abort();
    this.errorMessage.set(null);
    this.selSig.update((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  selectAllDiffItems(selected: boolean): void {
    this.abort();
    this.errorMessage.set(null);
    const d = this.comparison();
    this.selSig.set(selected && d ? new Set(d.changedItems.map((i) => i.id)) : new Set());
  }

  selectExplicitTermsOnly(): void {
    this.abort();
    this.errorMessage.set(null);
    const d = this.comparison();
    if (d) this.selSig.set(new Set(d.changedItems.filter((i) => i.category === 'explicit-term').map((i) => i.id)));
  }

  generateDraftExport(): DraftExportResult {
    const c = this.copySig();
    const r: DraftExportResult = c
      ? exportWorkingCopyAsDraftField(c, this.codec())
      : { ok: false, code: 'nameRequired' };
    this.exportResult.set(r);
    return r;
  }

  selectedSet(): ControlledTermSet | null {
    const c = this.copySig(),
      live = this.liveTargetField();
    if (!this.canApply() || !live || !c) return null;
    const proposed = { constraints: [...c.constraints], actions: [...c.actions] };
    const bad = findUnsupportedAction(proposed.actions);
    if (bad) {
      this.errorMessage.set(this.i18n.t('valueSetWorkbench.err.action', { action: bad.action }));
      return null;
    }
    const merged = buildSelectiveConstraintSet(live.controlledTermConstraints, proposed, this.selSig());
    return compareControlledTermSets(live.controlledTermConstraints, merged).hasChanges ? merged : null;
  }

  private swapTarget(index: number, dir: -1 | 1): number {
    const list = this.copySig()?.constraints;
    if (!list || index < 0 || index >= list.length) return -1;
    const k = list[index]!.sourceType;
    const peers = list.map((c, i) => (c.sourceType === k ? i : -1)).filter((i) => i >= 0);
    return peers[peers.indexOf(index) + dir] ?? -1;
  }

  private editCopy(patch: Partial<ValueSetWorkingCopy>): void {
    const c = this.copySig();
    if (!c) return;
    this.abort();
    this.errorMessage.set(null);
    this.pushCopy({ ...c, ...patch, hasLocalEdits: true });
  }

  private runRepo<T>(
    run: (src: CetpFieldSource, sig: AbortSignal) => Promise<T>,
    onOk: (v: T) => void,
    onErr: (e: unknown) => void,
  ): Promise<void> {
    const src = this.repository(),
      target = this.liveTargetField();
    if (!src || target === null || !this.isOpen()) return Promise.resolve();
    this.abort();
    const c = new AbortController();
    this.ctrl = c;
    const t = ++this.tok;
    this.repoBusy.set(true);
    this.repoError.set(null);
    return Promise.resolve()
      .then(() => run(src, c.signal))
      .then(
        (v) => {
          if (
            !c.signal.aborted &&
            t === this.tok &&
            this.isOpen() &&
            this.liveTargetField() === target &&
            this.repository() === src
          ) {
            onOk(v);
          }
        },
        (e) => {
          if (!c.signal.aborted && t === this.tok && this.isOpen()) onErr(e);
        },
      )
      .finally(() => {
        if (this.ctrl === c) {
          this.ctrl = null;
          this.repoBusy.set(false);
        }
      });
  }

  private clearUi(clearRepo: boolean): void {
    this.hist.set([]);
    this.selSig.set(new Set());

    this.errorMessage.set(null);
    this.importError.set(null);
    this.exportResult.set(null);
    this.pasteReview.set(null);
    if (clearRepo) {
      this.repoError.set(null);
      this.repoResults.set([]);
    }
  }

  private pushCopy(next: ValueSetWorkingCopy): void {
    const cur = this.copySig();
    if (cur) this.hist.set([...this.hist(), cur].slice(-WORKBENCH_LIMITS.maxUndoDepth));
    this.pasteReview.set(null);
    this.copySig.set(next);
    this.exportResult.set(null);
    this.syncSel();
  }

  private syncSel(): void {
    const d = this.comparison();
    this.selSig.set(d ? new Set(d.changedItems.map((i) => i.id)) : new Set());
  }

  private abort(): void {
    this.tok++;
    this.ctrl?.abort();
    this.ctrl = null;
    this.repoBusy.set(false);
  }

  private impErr(code: ImportFailureCode, detail?: string): string {
    if (code === 'tooLarge') return this.i18n.t('valueSetWorkbench.err.tooLarge');
    if (code === 'unsupportedAction') return this.i18n.t('valueSetWorkbench.err.action', { action: detail ?? '' });
    return this.i18n.t(
      `valueSetWorkbench.imp.err.${code === 'incompatibleLiteralField' ? 'literal' : code === 'notStandaloneField' || code === 'incompatibleFieldType' ? 'notField' : 'invalid'}`,
    );
  }
}
