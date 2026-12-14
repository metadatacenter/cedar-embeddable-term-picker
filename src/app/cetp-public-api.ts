export type {
  BranchConstraint,
  ClassConstraint,
  ControlledTermAction,
  ControlledTermConfig,
  ControlledTermSet,
  ControlledTermVersionRef,
  OntologyConstraint,
  PropertyConstraint,
  ValueSetConstraint,
} from './search/constraint-set';
export type { ConstraintLinks } from './search/constraint-links';
import type { ControlledTermSet } from './search/constraint-set';
/**
 * The contract an embedding page programs against.
 *
 * Re-exported from `search/search-types`, `search/constraint-set` and
 * `search/constraint-links`, which import only from beside them, so every path a host's
 * compiler follows from here is inside
 * the published package. The package carries every declaration this reaches and
 * refuses one that imports a package, and its check compiles a host against the
 * staged package alone, so an import of anything outside fails the build rather than
 * shipping a `.d.ts` that names it.
 *
 * Types only, with no runtime values. The shipped bundle is a script that
 * registers a custom element and exports nothing at all, so a `const` declared
 * here would satisfy a host's compiler and then be `undefined` at runtime — which
 * is also why the tag name below appears only in `HTMLElementTagNameMap` rather than
 * as an exported string.
 */
export type {
  BranchHit,
  ClassHit,
  Hit,
  MatchedLabel,
  OntologyHit,
  PropertyHit,
  PropertyKind,
  SearchKind,
  SelectedConstraint,
  SourceSelector,
  TermRef,
  ValueSetHit,
  VersionInfo,
  VersionSelector,
} from './search/search-types';

import type { SearchKind, SelectedConstraint, SourceSelector } from './search/search-types';

/** The languages the picker speaks. */
export type CetpLanguage = 'en' | 'hu';

/** One validation issue in the picker's editable constraint set. */
export interface CetpValidationIssue {
  path: string;
  code: string;
  row?: number;
}

/** Validation report for the picker's editable constraint set. */
export interface CetpValidationReport {
  valid: boolean;
  issues: CetpValidationIssue[];
}

/** Configuration or network diagnostic emitted on the picker's `diagnostic` event. */
export interface CetpDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

/**
 * The picker, as a host sees it.
 *
 * `terminologyBaseUrl` is required for terminology search: unset or blank, the picker fails closed
 * without sending requests to the host page's origin (pass `"/"` to target a same-origin proxy).
 */
export interface CedarEmbeddableTermPickerElement extends HTMLElement {
  query: string;
  /**
   * The language of every string the picker shows, `en` unless set. Also settable as the
   * `language` attribute, and changeable at any time. A tag with a region, such as `hu-HU`, is read
   * by its language, and any other value falls back to `en`.
   */
  get language(): CetpLanguage;
  set language(value: CetpLanguage | string | null);
  /**
   * The enabled types. When they are omitted, `constraints` mode enables all five, `constraint` mode
   * every kind but `property`, and `term` mode `class` alone. An empty array enables none.
   */
  termTypes?: readonly SearchKind[];
  /** Maximum table entries; omitted means unlimited. */
  maximumTerms?: number;
  /**
   * Term mode only emits individual terms, for a field's default value, and never shows the table.
   * Also settable as the `selection-mode` attribute. A value other than these three is read as
   * `constraints`, the default.
   */
  selectionMode: 'constraint' | 'constraints' | 'term';
  constraintSet: ControlledTermSet;
  constraintContext?: CetpConstraintContext;
  fieldSource?: CetpFieldSource;
  fieldCodec?: CetpFieldCodec;
  /** Fixed vocabulary scope; empty means search all sources. */
  sources: readonly SourceSelector[];
  /**
   * The constraints of the field a term is chosen for. In term mode the search looks only within
   * the ones that hold terms, and takes precedence over `sources`.
   */
  fieldConstraints?: ControlledTermSet;
  terminologyBaseUrl: string | null;
  /** Suppress selection reporting without disabling search. Defaults to false. */
  disableSelectionTelemetry: boolean;
  /** Read-only validation report for the editable constraint set. */
  readonly validationReport: CetpValidationReport;

  /*
   * The DOM overload first, and it is load-bearing rather than a courtesy.
   *
   * Naming this element in `HTMLElementTagNameMap` is what makes
   * `document.querySelector('cedar-embeddable-term-picker')` typed — and it is also what
   * makes Angular resolve this interface as the host element type when it checks
   * the component's own host bindings. Without this overload the narrowest match
   * for `keydown` became the catch-all below, `$event` collapsed to `Event`, and
   * the production build failed on the component's own Escape handler.
   */
  addEventListener<K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (this: HTMLElement, event: HTMLElementEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: 'constraintsChanged',
    listener: (event: CustomEvent<void>) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: 'constraintsSelected',
    listener: (event: CustomEvent<ControlledTermSet>) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: 'selected',
    listener: (event: CustomEvent<SelectedConstraint>) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: 'cancelled',
    listener: (event: CustomEvent<void>) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: 'diagnostic',
    listener: (event: CustomEvent<CetpDiagnostic>) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;

  /* The same overloads, so a listener typed for one of the picker's events can also be removed. */
  removeEventListener<K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (this: HTMLElement, event: HTMLElementEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: 'constraintsChanged',
    listener: (event: CustomEvent<void>) => void,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: 'constraintsSelected',
    listener: (event: CustomEvent<ControlledTermSet>) => void,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: 'selected',
    listener: (event: CustomEvent<SelectedConstraint>) => void,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: 'cancelled',
    listener: (event: CustomEvent<void>) => void,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: 'diagnostic',
    listener: (event: CustomEvent<CetpDiagnostic>) => void,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
}

declare global {
  interface Window {
    /** Promise for the page-wide CETP Angular bootstrap that claimed registration. */
    cedarEmbeddableTermPickerBootstrap?: Promise<unknown>;
    /** Version of the CETP bundle that won the page-wide bootstrap slot. */
    cedarEmbeddableTermPickerVersion?: string;
  }

  interface HTMLElementTagNameMap {
    'cedar-embeddable-term-picker': CedarEmbeddableTermPickerElement;
  }
}

/** Optional, local-only information about the field being edited. */
export interface CetpConstraintContext {
  name: string;
  helpText?: string;
  atId?: string;
  defaultValue?: { kind: 'iri'; iri: string; label?: string };
  artifact?: {
    version?: string | null;
    publicationStatus?: 'bibo:draft' | 'bibo:published' | null;
    createdOn?: string | null;
    modifiedOn?: string | null;
    derivedFrom?: string | null;
    previousVersion?: string | null;
  };
}

export interface CetpFieldResult {
  id: string;
  name: string;
  type: 'field';
  version?: string | null;
  status?: string | null;
}

/** Read-only repository access. Never accepts a save or publish operation. */
export interface CetpFieldSource {
  search(query: string, options: { signal: AbortSignal }): Promise<{ results: readonly CetpFieldResult[] }>;
  load(item: CetpFieldResult, options: { signal: AbortSignal }): Promise<Record<string, unknown>>;
  open?(item: { id: string; type: 'field' }): void;
}

/** Local field conversion from a host that already carries the CEDAR model reader and writer. */
export interface CetpFieldCodec {
  read(json: string): CetpConstraintContext & { type: string; controlledTermConstraints?: ControlledTermSet };
  write(draft: {
    name: string;
    description: string;
    derivedFrom: string | null;
    constraints: ControlledTermSet;
  }): Record<string, unknown>;
}
