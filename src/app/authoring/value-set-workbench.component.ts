import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import type { InterpolationParameters as MessageParams } from '@ngx-translate/core';
import type { CetpFieldCodec, CetpFieldResult, CetpFieldSource } from '../cetp-public-api';
import type { Field, ControlledTermSet, ControlledTermConfig } from './field';
import { Localizer, countKey } from '../i18n/localization';
import { publicationStatusLabel } from './publication-status';
import { ValueSetDiffItem } from './value-set-workbench.diff';
import {
  ValueSetWorkingCopy,
  constraintDisplayLabel,
  constraintIdentifier,
  constraintSourceAcronym,
  formatVersionPin,
  isBranchConstraint,
  isExplicitTerm,
} from './value-set-workbench.model';
import { PasteRowIssue } from './value-set-workbench.paste';
import { ValueSetWorkbenchService } from './value-set-workbench.service';

type Panel = 'none' | 'import' | 'repository' | 'paste' | 'export';

@Component({
  selector: 'cetp-value-set-workbench',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ValueSetWorkbenchService],
  templateUrl: './value-set-workbench.component.html',
  styleUrl: './value-set-workbench.component.scss',
})
export class ValueSetWorkbenchComponent {
  readonly field = input.required<Field>();

  readonly codec = input<CetpFieldCodec>();
  readonly repository = input<CetpFieldSource>();
  readonly applied = output<ControlledTermSet>();
  readonly cancelled = output<void>();
  readonly wb = inject(ValueSetWorkbenchService);
  private readonly i18n = inject(Localizer);

  readonly labelOf = constraintDisplayLabel;
  readonly idOf = constraintIdentifier;
  readonly isExplicit = isExplicitTerm;

  readonly panel = signal<Panel>('none');
  readonly text = signal('');
  readonly src = signal('');
  readonly notice = signal<string | null>(null);
  readonly rowErr = signal<string | null>(null);

  readonly tabs = computed(() => {
    if (!this.codec()) return [{ id: 'paste' as const, k: 'act.paste' }];
    const out: { id: Panel; k: string }[] = [{ id: 'import', k: 'act.imp' }];
    if (this.wb.canSearchRepository()) out.push({ id: 'repository', k: 'act.repo' });
    out.push({ id: 'paste', k: 'act.paste' }, { id: 'export', k: 'act.exp' });
    return out;
  });

  readonly provRows = computed(() => {
    const p = this.wb.workingCopy()?.sourceProvenance;
    if (!p) return [];
    const rows: { k: string; v: string; open?: boolean }[] = [
      { k: this.v('prv.origin'), v: this.v(`prv.o.${p.origin.replace('-', '')}`) },
      { k: this.t('settings.displayLabel'), v: p.fieldName || this.t('common.notSpecified') },
    ];
    if (p.fieldAtId)
      rows.push({ k: this.v('prv.id'), v: p.fieldAtId, open: p.hasDurableProvenance && this.wb.hostSupportsOpen() });
    if (p.version) rows.push({ k: this.t('settings.version'), v: p.version });
    const st = publicationStatusLabel(p.publicationStatus);
    if (st) rows.push({ k: this.t('common.publicationStatus'), v: this.t(st) });
    if (p.derivedFrom) rows.push({ k: this.t('settings.derivedFrom'), v: p.derivedFrom });
    return rows;
  });

  readonly pasteIssues = computed(() => {
    const r = this.wb.pasteReview();
    return !r || r.fatalError ? [] : [...r.duplicates, ...r.errors].map((iss) => this.issueText(iss));
  });

  readonly panelErr = computed(() => {
    const p = this.panel();
    if (p === 'import') return this.wb.importError();
    if (p === 'repository') return this.wb.repoError() || this.wb.importError();
    if (p === 'paste') {
      const f = this.wb.pasteReview()?.fatalError;
      return !f
        ? null
        : f === 'literalListNotAllowed'
          ? this.v('imp.err.literal')
          : this.v(`pst.f.${f === 'empty' ? 'empty' : 'limit'}`);
    }
    if (p === 'export') {
      const r = this.wb.exportResult();
      return !r || r.ok
        ? null
        : r.code === 'unsupportedAction'
          ? this.v('err.action', { action: r.detail ?? '' })
          : this.v('exp.err');
    }
    return null;
  });

  readonly exportJson = computed(() => {
    const r = this.wb.exportResult();
    return r?.ok ? r.jsonText : '';
  });

  constructor() {
    effect(() => {
      const field = this.field(),
        repo = this.repository(),
        codec = this.codec();
      untracked(() => this.wb.open(field, repo, codec));
    });
  }

  t(key: string, params?: MessageParams): string {
    return this.i18n.t(key, params);
  }
  v(key: string, params?: MessageParams): string {
    return this.i18n.t(`valueSetWorkbench.${key}`, params);
  }
  vc(key: string, count: number): string {
    return this.i18n.t(countKey(`valueSetWorkbench.${key}`, count), { count });
  }
  val(e: Event): string {
    return (e.target as HTMLInputElement | HTMLTextAreaElement).value;
  }
  setPanel(p: Panel): void {
    const next = this.panel() === p ? 'none' : p;
    this.wb.discardPendingInput();
    this.panel.set(next);
    this.text.set('');
    this.notice.set(null);
    if (next === 'export') this.wb.generateDraftExport();
  }

  importNow(): void {
    if (this.wb.importJson(this.text())) {
      this.text.set('');
      this.panel.set('none');
      this.rowErr.set(null);
    }
  }

  onFile(e: Event): void {
    const inp = e.target as HTMLInputElement | null;
    const f = inp?.files?.[0];
    if (!f) return;
    inp.value = '';
    void this.wb.importFile(f).then((ok) => {
      if (ok) {
        this.panel.set('none');
        this.rowErr.set(null);
      }
    });
  }

  loadRepo(item: CetpFieldResult): void {
    void this.wb.importRepositoryField(item).then((ok) => {
      if (ok) {
        this.panel.set('none');
        this.rowErr.set(null);
      }
    });
  }

  addPaste(): void {
    const n = this.wb.addReviewedPasteToWorkingCopy();
    if (n > 0) {
      this.text.set('');
      this.notice.set(this.vc('pst.added', n));
      this.panel.set('none');
    }
  }

  editTerm(idx: number, patch: { label?: string; source?: string }): void {
    this.rowErr.set(this.wb.editExplicitTerm(idx, patch));
  }

  rowMeta(c: ControlledTermConfig): string {
    const p: string[] = [];
    if (!isExplicitTerm(c)) {
      const s = constraintSourceAcronym(c);
      if (s) p.push(s);
      if (isBranchConstraint(c) && c.searchDepth) p.push(this.v('depth', { depth: c.searchDepth }));
    }
    p.push(formatVersionPin(c.version) || this.v('pin'));
    return p.join(' · ');
  }

  badge(item: ValueSetDiffItem): string {
    return this.v(`dif.b.${item.changeKind !== 'changed' ? item.changeKind : item.pinChanged ? 'pin' : 'changed'}`);
  }

  kind(c: ControlledTermConfig): string {
    return this.v(`kind.${c.sourceType.replace('-', '')}`);
  }

  provHint(c: ValueSetWorkingCopy): string {
    return [
      !c.sourceProvenance.hasDurableProvenance ? this.v('prv.noDurable') : '',
      c.hasPastedRows ? this.v('prv.unsynced') : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  pinDiff(item: ValueSetDiffItem): string {
    return item.pinChanged
      ? this.v('dif.pin', { before: item.beforePin || this.v('pin'), after: item.afterPin || this.v('pin') })
      : '';
  }

  textLabel(): string {
    const p = this.panel();
    return this.v(p === 'import' ? 'imp.label' : p === 'paste' ? 'pst.label' : 'act.exp');
  }

  copyExport(): void {
    const s = this.exportJson();
    if (!s) return;
    navigator.clipboard?.writeText(s).then(
      () => this.notice.set(this.v('exp.copied')),
      () => undefined,
    );
  }

  downloadExport(): void {
    const r = this.wb.exportResult();
    if (!r?.ok) return;
    const u = URL.createObjectURL(new Blob([r.jsonText], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = u;
    a.download = r.filename;
    a.click();
    URL.revokeObjectURL(u);
  }

  apply(): void {
    const set = this.wb.selectedSet();
    if (set) this.applied.emit(set);
  }
  private issueText(iss: PasteRowIssue): string {
    const c = iss.code;
    const k =
      c === 'missingIri' || c === 'missingLabel' || c === 'missingSource'
        ? 'req'
        : c === 'invalidIri' || c === 'unsafeScheme'
          ? 'iri'
          : c === 'duplicateInPaste'
            ? 'dup'
            : c === 'conflictingDuplicate'
              ? 'conflict'
              : c === 'alreadyInWorkingCopy'
                ? 'exists'
                : 'bad';
    return this.v(`pst.r.${k}`, { line: iss.line, firstLine: iss.firstLine ?? iss.line });
  }
}
