import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  WritableSignal,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { JsonSourcePolicy } from './field';
import type { Field } from './field';

import { Localizer } from '../i18n/localization';
import { CountKeyPipe } from './count-key.pipe';
import {
  buildSingleBranchRootAlternative,
  buildVersionContext,
  emptySampleState,
  evaluateOfflineExplicitListMembership,
  isSimpleExplicitList,
  isValidExampleIri,
  MembershipVerdict,
  normalizeExampleIri,
  PreviewSampleState,
  sampleSimpleExplicitList,
  SerializedValueConstraints,
  serializePreviewConstraints,
  SourceVersionContext,
  VersionBindingMode,
} from './controlled-term-preview';
import {
  fetchIntegratedSearchSample,
  PREVIEW_DEBOUNCE_MS,
  PREVIEW_MAX_RESULTS,
  PREVIEW_PAGE_SIZE,
  verifyPreviewTerm,
} from './controlled-term-preview-client';

type PreviewSide = 'captured' | 'alternative';

interface TranslatedMessage {
  readonly key: string;
  readonly params?: Record<string, string | number>;
}

/** Tracks one cancellable async lane so late replies from superseded generations are ignored. */
class PreviewLane {
  gen = 0;
  private controller: AbortController | null = null;

  start(): { readonly gen: number; readonly signal: AbortSignal } {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    return { gen: ++this.gen, signal: controller.signal };
  }

  cancel(): void {
    this.gen++;
    this.controller?.abort();
    this.controller = null;
  }
}

const BINDING_KEYS: Record<VersionBindingMode, string> = {
  'all-pinned': `controlledTerms.previewChoices.binding.allPinned`,
  mixed: `controlledTerms.previewChoices.binding.mixed`,
  unpinned: `controlledTerms.previewChoices.binding.unpinned`,
};
const FAILURE_KEYS: Record<string, string> = {
  pinnedVersionUnavailable: `controlledTerms.previewChoices.samplePinnedUnavailable`,
  unresolvedConstraint: `controlledTerms.previewChoices.sampleUnresolvedConstraint`,
  notConfigured: `controlledTerms.previewChoices.notConfigured`,
  timeout: `controlledTerms.previewChoices.sampleTimeout`,
};

@Component({
  selector: 'cetp-controlled-term-preview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, TranslatePipe, CountKeyPipe],
  templateUrl: './controlled-term-preview.component.html',
  styleUrl: './controlled-term-preview.component.scss',
})
export class ControlledTermPreviewComponent {
  readonly field = input.required<Field>();
  readonly documentId = input<number>(0);

  private readonly i18n = inject(Localizer);
  private readonly destroyRef = inject(DestroyRef);

  readonly baseUrl = input<string | null>(null);
  readonly language = this.i18n.language;

  readonly capturedConstraints = computed(() => serializePreviewConstraints(this.field().controlledTermConstraints));
  readonly capturedKey = computed(() => {
    const vc = this.capturedConstraints();
    return vc ? JsonSourcePolicy.stringify(vc) : '';
  });
  readonly versionContext = computed(() => {
    const vc = this.capturedConstraints();
    return vc ? buildVersionContext(vc) : null;
  });
  readonly branchAlternative = computed(() =>
    buildSingleBranchRootAlternative(this.field().controlledTermConstraints, this.capturedConstraints()),
  );
  readonly localExplicitList = computed(() => {
    const vc = this.capturedConstraints();
    return vc !== null && isSimpleExplicitList(vc);
  });
  readonly codedDefault = computed(() => {
    const value = this.field().defaultValue;
    return value.kind === 'iri' && value.iri ? { iri: value.iri, label: value.label ?? '' } : null;
  });

  readonly compareRoot = signal(false);
  readonly comparing = computed(() => this.compareRoot() && this.branchAlternative() !== null);
  readonly searchText = signal('');
  readonly capturedOffset = signal(0);
  readonly alternativeOffset = signal(0);

  readonly capturedSample = signal<PreviewSampleState>(emptySampleState(PREVIEW_PAGE_SIZE));
  readonly alternativeSample = signal<PreviewSampleState>(emptySampleState(PREVIEW_PAGE_SIZE));
  readonly capturedDefaultVerdict = signal<MembershipVerdict | null>(null);
  readonly alternativeDefaultVerdict = signal<MembershipVerdict | null>(null);

  readonly exampleIri = signal('');
  readonly checkedExampleIri = signal<string | null>(null);
  readonly capturedExampleVerdict = signal<MembershipVerdict | null>(null);
  readonly alternativeExampleVerdict = signal<MembershipVerdict | null>(null);

  private readonly contextSignature = computed(() =>
    JSON.stringify([
      this.documentId(),
      this.field().id,
      this.field().atId ?? '',
      this.baseUrl(),
      this.language(),
      this.capturedKey(),
    ]),
  );
  private readonly defaultSignature = computed(() =>
    JSON.stringify([this.contextSignature(), this.codedDefault()?.iri ?? '']),
  );

  private contextGen = 0;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly lanes = {
    sample: { captured: new PreviewLane(), alternative: new PreviewLane() },
    default: { captured: new PreviewLane(), alternative: new PreviewLane() },
    example: { captured: new PreviewLane(), alternative: new PreviewLane() },
  };

  constructor() {
    this.destroyRef.onDestroy(() => this.cancelAll());

    effect(() => {
      this.contextSignature();
      untracked(() => {
        this.cancelAll();
        this.capturedOffset.set(0);
        this.alternativeOffset.set(0);
        if (!this.branchAlternative()) this.compareRoot.set(false);
        this.checkedExampleIri.set(null);
        this.capturedExampleVerdict.set(null);
        this.alternativeExampleVerdict.set(null);
        this.loadSample('captured', 0);
        if (this.comparing()) this.loadSample('alternative', 0);
        else this.alternativeSample.set(emptySampleState(PREVIEW_PAGE_SIZE));
      });
    });

    effect(() => {
      this.defaultSignature();
      untracked(() => {
        this.lanes.default.captured.cancel();
        this.lanes.default.alternative.cancel();
        const def = this.codedDefault();
        if (!def || !this.capturedConstraints()) {
          this.capturedDefaultVerdict.set(null);
          this.alternativeDefaultVerdict.set(null);
          return;
        }
        this.loadVerdict('default', 'captured', def.iri);
        if (this.comparing()) this.loadVerdict('default', 'alternative', def.iri);
        else this.alternativeDefaultVerdict.set(null);
      });
    });
  }

  toggleCompareRoot(): void {
    if (!this.branchAlternative()) return;
    const next = !this.compareRoot();
    this.compareRoot.set(next);
    this.alternativeOffset.set(0);
    if (!next) {
      this.lanes.sample.alternative.cancel();
      this.lanes.default.alternative.cancel();
      this.lanes.example.alternative.cancel();
      this.alternativeSample.set(emptySampleState(PREVIEW_PAGE_SIZE));
      this.alternativeDefaultVerdict.set(null);
      this.alternativeExampleVerdict.set(null);
      return;
    }
    if (this.searchTimer !== undefined) {
      this.alternativeSample.set({
        ...emptySampleState(PREVIEW_PAGE_SIZE, 'loading'),
        filtered: this.searchText().trim().length > 0,
      });
    } else {
      this.loadSample('alternative', 0);
    }
    const def = this.codedDefault();
    if (def) this.loadVerdict('default', 'alternative', def.iri);
    const checked = this.checkedExampleIri();
    if (checked && isValidExampleIri(checked)) this.loadVerdict('example', 'alternative', checked);
  }

  onSearchInput(value: string): void {
    this.searchText.set(value);
    this.clearSearchTimer();
    this.lanes.sample.captured.cancel();
    this.lanes.sample.alternative.cancel();
    this.capturedOffset.set(0);
    this.alternativeOffset.set(0);
    if ((this.localExplicitList() && !this.comparing()) || !this.baseUrl()) {
      this.loadSample('captured', 0);
      if (this.comparing()) this.loadSample('alternative', 0);
      return;
    }
    const filtered = value.trim().length > 0;
    this.capturedSample.set({ ...emptySampleState(PREVIEW_PAGE_SIZE, 'loading'), filtered });
    if (this.comparing()) this.alternativeSample.set({ ...emptySampleState(PREVIEW_PAGE_SIZE, 'loading'), filtered });
    const scheduledGen = this.contextGen;
    this.searchTimer = setTimeout(() => {
      this.searchTimer = undefined;
      if (this.destroyRef.destroyed || scheduledGen !== this.contextGen) return;
      this.loadSample('captured', 0);
      if (this.comparing()) this.loadSample('alternative', 0);
    }, PREVIEW_DEBOUNCE_MS);
  }

  changePage(side: PreviewSide, delta: -1 | 1): void {
    const offsetSignal = side === 'captured' ? this.capturedOffset : this.alternativeOffset;
    const next = Math.max(0, offsetSignal() + delta * PREVIEW_PAGE_SIZE);
    if (next >= PREVIEW_MAX_RESULTS || next === offsetSignal()) return;
    offsetSignal.set(next);
    this.loadSample(side, next);
  }

  retrySample(side: PreviewSide): void {
    this.loadSample(side, side === 'captured' ? this.capturedOffset() : this.alternativeOffset());
  }

  onExampleIriInput(value: string): void {
    this.exampleIri.set(value);
    this.lanes.example.captured.cancel();
    this.lanes.example.alternative.cancel();
    this.checkedExampleIri.set(null);
    this.capturedExampleVerdict.set(null);
    this.alternativeExampleVerdict.set(null);
  }

  checkExampleIri(): void {
    const iri = normalizeExampleIri(this.exampleIri());
    this.lanes.example.captured.cancel();
    this.lanes.example.alternative.cancel();
    if (!iri) {
      this.checkedExampleIri.set(null);
      this.capturedExampleVerdict.set(null);
      this.alternativeExampleVerdict.set(null);
      return;
    }
    this.checkedExampleIri.set(iri);
    if (!isValidExampleIri(iri)) {
      this.capturedExampleVerdict.set({ iri, state: 'unresolved', reasonCode: 'invalidIri' });
      this.alternativeExampleVerdict.set(null);
      return;
    }
    this.loadVerdict('example', 'captured', iri);
    if (this.comparing()) this.loadVerdict('example', 'alternative', iri);
    else this.alternativeExampleVerdict.set(null);
  }

  bindingKey(mode: VersionBindingMode): string {
    return BINDING_KEYS[mode];
  }

  sourceKindKey(kind: SourceVersionContext['kind']): string {
    return `controlledTerms.previewChoices.sourceKind.${kind}`;
  }

  sourceVersion(source: SourceVersionContext): TranslatedMessage {
    if (!source.pinned) return { key: BINDING_KEYS.unpinned };
    const version = source.declaredVersion || source.versionId || '';
    return source.effectiveDate
      ? { key: `controlledTerms.previewChoices.sourcePinnedDated`, params: { version, date: source.effectiveDate } }
      : { key: `controlledTerms.previewChoices.sourcePinned`, params: { version } };
  }

  sampleSummary(sample: PreviewSampleState): TranslatedMessage {
    if (sample.items.length === 0) {
      return {
        key: sample.filtered
          ? `controlledTerms.previewChoices.sampleFilteredEmpty`
          : `controlledTerms.previewChoices.sampleEmpty`,
      };
    }
    const start = sample.offset + 1;
    const end = sample.offset + sample.items.length;
    if (sample.localOnly && sample.totalCount !== null) {
      return {
        key: `controlledTerms.previewChoices.sampleLocalCount`,
        params: { start, end, total: sample.totalCount },
      };
    }
    if (sample.countCapped) {
      return sample.countReliable && sample.totalCount !== null
        ? { key: `controlledTerms.previewChoices.sampleCountCapped`, params: { start, end, total: sample.totalCount } }
        : { key: `controlledTerms.previewChoices.sampleCountCappedUnknown`, params: { start, end } };
    }
    return sample.countReliable && sample.totalCount !== null
      ? { key: `controlledTerms.previewChoices.sampleCount`, params: { start, end, total: sample.totalCount } }
      : { key: `controlledTerms.previewChoices.sampleCountUnknown`, params: { start, end } };
  }

  sampleFailureKey(sample: PreviewSampleState): string {
    return (sample.reasonCode && FAILURE_KEYS[sample.reasonCode]) || `controlledTerms.previewChoices.sampleUnavailable`;
  }

  verdictStatusKey(state: MembershipVerdict['state']): string {
    return `controlledTerms.previewChoices.status.${state === 'checking' ? 'unresolved' : state}`;
  }

  verdictReasonKey(verdict: MembershipVerdict): string {
    if (verdict.reasonCode === 'notConfigured') return `controlledTerms.previewChoices.notConfigured`;
    return `controlledTerms.previewChoices.verdict.${verdict.reasonCode ?? 'serviceUnavailable'}`;
  }

  pageNumber(sample: PreviewSampleState): number {
    return Math.floor(sample.offset / sample.limit) + 1;
  }

  private constraintsFor(side: PreviewSide): SerializedValueConstraints | null {
    return side === 'captured' ? this.capturedConstraints() : (this.branchAlternative()?.valueConstraints ?? null);
  }

  private loadSample(side: PreviewSide, offset: number): void {
    const vc = this.constraintsFor(side);
    const target = side === 'captured' ? this.capturedSample : this.alternativeSample;
    const filtered = this.searchText().trim().length > 0;
    if (!vc) {
      target.set(emptySampleState(PREVIEW_PAGE_SIZE));
      return;
    }
    if (side === 'captured' && isSimpleExplicitList(vc)) {
      target.set(sampleSimpleExplicitList(vc, this.searchText(), offset, PREVIEW_PAGE_SIZE));
      return;
    }
    const base = this.baseUrl();
    if (!base) {
      target.set({
        ...emptySampleState(PREVIEW_PAGE_SIZE, 'unavailable'),
        offset,
        filtered,
        reasonCode: 'notConfigured',
      });
      return;
    }

    const ctxGen = this.contextGen;
    const lane = this.lanes.sample[side];
    const { gen, signal } = lane.start();
    target.set({ ...emptySampleState(PREVIEW_PAGE_SIZE, 'loading'), offset, filtered });

    void fetchIntegratedSearchSample(base, vc, {
      query: this.searchText(),
      offset,
      limit: PREVIEW_PAGE_SIZE,
      language: this.language(),
      signal,
    }).then((result) => {
      if (this.destroyRef.destroyed || ctxGen !== this.contextGen || gen !== lane.gen || signal.aborted || !result) {
        return;
      }
      target.set(result);
    });
  }

  private loadVerdict(kind: 'default' | 'example', side: PreviewSide, iri: string): void {
    const vc = this.constraintsFor(side);
    const target: WritableSignal<MembershipVerdict | null> =
      kind === 'default'
        ? side === 'captured'
          ? this.capturedDefaultVerdict
          : this.alternativeDefaultVerdict
        : side === 'captured'
          ? this.capturedExampleVerdict
          : this.alternativeExampleVerdict;
    if (!vc) {
      target.set(null);
      return;
    }
    if (!isValidExampleIri(iri)) {
      target.set({ iri, state: 'unresolved', reasonCode: 'invalidIri' });
      return;
    }
    const base = this.baseUrl();
    if (!base) {
      target.set(
        side === 'captured' && isSimpleExplicitList(vc)
          ? evaluateOfflineExplicitListMembership(iri, vc)
          : { iri, state: 'unavailable', reasonCode: 'notConfigured' },
      );
      return;
    }

    const ctxGen = this.contextGen;
    const lane = this.lanes[kind][side];
    const { gen, signal } = lane.start();
    target.set({ iri, state: 'checking' });

    void verifyPreviewTerm(base, vc, iri, { signal }).then((verdict) => {
      if (this.destroyRef.destroyed || ctxGen !== this.contextGen || gen !== lane.gen || signal.aborted || !verdict) {
        return;
      }
      target.set(verdict);
    });
  }

  private clearSearchTimer(): void {
    if (this.searchTimer !== undefined) {
      clearTimeout(this.searchTimer);
      this.searchTimer = undefined;
    }
  }

  private cancelAll(): void {
    this.contextGen++;
    this.clearSearchTimer();
    for (const pair of Object.values(this.lanes)) {
      pair.captured.cancel();
      pair.alternative.cancel();
    }
  }
}
