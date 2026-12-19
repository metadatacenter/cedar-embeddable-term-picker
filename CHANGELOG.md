# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Authors can choose which terms of a branch a field accepts: the root and its descendants, the descendants alone, or only the leaf terms. A collapsed branch row shows a scope or depth other than the default.
- Authors can include retired and obsolete terms in a field. While they are excluded, the table warns about a retired term in the set and offers to include them in one click.

## [1.0.12] - 2026-12-14

Aligns with `cedar-model-typescript-library@1.0.38`.

### Added

- Authors can include a branch's root term among the field's choices and preview only the selected constraints.
- Shows release-specific details for each constraint, including its source and identifier, and expands each constraint on request.

### Changed

- Opens directly on the selected terms and search, without a separate preview and workbench.
- Asks for the ontology before searching, and keeps ontology discovery separate from filtering terms.
- Uses the source system as the authority when a term names none, and covers release metadata and parent lists.
- Keeps the ontology finder prompt readable at 320 CSS pixels, sizes the filter chip with the shared tokens, and adopts the newest design tokens.

## [1.0.11] - 2026-12-13

Aligns with `cedar-model-typescript-library@1.0.38`.

- Set `picker.disableSelectionTelemetry = true` before use to turn off selection reporting while keeping search available. Reporting remains enabled by default.
- Selection reports now record the position displayed when a user chooses a source. Filtered and alphabetical choices are marked as narrowed so they stay out of unrestricted popularity counts.
- The picker starts a new reporting session when the terminology endpoint changes.

## [1.0.10] - 2026-12-12

Aligns with `cedar-model-typescript-library@1.0.38`.

### Added

- Adds a sort control that narrows results, and marks imported terms with their provenance.

### Changed

- Adopts the shared document resets and the inset scrollbar recipe from the design tokens.
- Sends shadow selection telemetry to `POST /search/selections`.
- Uses the shared minimum target size for the sort control.

### Fixed

- Blocks stale term selections and telemetry while the search context changes.
- Searches again when the selection mode changes and the tabs do not.
- Stops reading more results once a full page adds nothing new.
- Says that no ontology holds a match only after a ranking for the text has returned.
- Keeps the open group with the tab it was opened on, and keeps the answer when white space follows the query.

## [1.0.9] - 2026-12-10

Aligns with `cedar-model-typescript-library@1.0.38`.

### Changed

- Bundles `cedar-model-typescript-library@1.0.38`, which returns immutable models and reads large templates as fast as before; the term picker's embedding properties and events are unchanged.

## [1.0.8] - 2026-12-10

Aligns with `cedar-model-typescript-library@1.0.37`.

### Changed

- Bundles `cedar-model-typescript-library@1.0.37`, which returns immutable models.

### Fixed

- Keeps every result when loading more pages of a search, and no longer shows results from a search or hierarchy the author has already left.
- Refreshes cached result groups when the selection or the chosen sources change.

## [1.0.7] - 2026-12-10

Aligns with `cedar-model-typescript-library@1.0.36`.

### Changed

- Renders results faster, caches searches and narrows long result lists more quickly.
- Bundles `cedar-model-typescript-library@1.0.36`, which validates large templates faster.

## [1.0.6] - 2026-12-09

Aligns with `cedar-model-typescript-library@1.0.35`.

### Changed

- Shows and pins a terminology version's effective date exactly as the terminology server reports it, now always a calendar day.

## [1.0.5] - 2026-12-08

Aligns with `cedar-model-typescript-library@1.0.35`.

### Changed

- Bundles `cedar-model-typescript-library@1.0.35` and enforces package-build guards against embedded package metadata.

## [1.0.4] - 2026-12-08

Aligns with `cedar-model-typescript-library@1.0.34`.

### Fixed

- Imports only `version` from `package.json` in the custom element entry point so the production bundle no longer embeds package metadata.

## [1.0.3] - 2026-12-08

Aligns with `cedar-model-typescript-library@1.0.34`.

### Changed

- Aligns the custom element contract, fail-closed endpoint validation, design-token scoping, and diagnostics, and adopts flat integrated-search and canonical terminology hierarchy pagination fields.
- Ships standalone TypeScript declarations usable without installing the model library, and times out stalled terminology requests after 30 seconds.

### Fixed

- Improves keyboard, IME Escape, focus restoration, forced-colours framing, and locale-aware number formatting across search, hierarchy, and narrowing panels.
- Hardens constraint validation, reactive Proxy constraint handling, multi-release term lookup, and concurrent property-panel requests.

## [1.0.2] - 2026-12-06

Aligns with `cedar-model-typescript-library@1.0.33`.

### Changed

- Bundles `cedar-model-typescript-library@1.0.33`, which scans YAML and policy values in linear time.

## [1.0.1] - 2026-12-04

Aligns with `cedar-model-typescript-library@1.0.32`.

- Adopt the model library's instance completion and serialization corrections.
- Update the build tooling to cross-spawn 7.1.2 to address Windows command and argument injection advisories.

## [1.0.0] - 2026-12-03

Aligns with `cedar-model-typescript-library@1.0.31`.

### Changed

- Bundles `cedar-model-typescript-library@1.0.31`, which reads, completes and writes artifacts as the Java libraries do in more cases.
- States the page size on every search request.

### Fixed

- Keeps a term's details with the tab selected for it.

## [0.1.6] - 2026-11-30

Aligns with `cedar-model-typescript-library@1.0.30`.

### Changed

- Bundles `cedar-model-typescript-library@1.0.30`, which reports a runaway regular-expression check as a timeout in every browser engine, as the Java validator does.

## [0.1.5] - 2026-11-27

Aligns with `cedar-model-typescript-library@1.0.29`.

### Changed

- Sends terminology query parameters in the terminology server's canonical snake case, such as `source_acronym`, `term_iri` and `version_id`.
- Keeps the compact picker's search at full width when a term is picked, so marking a row moves neither the search, the Ontologies filter nor the results.

## [0.1.4] - 2026-11-24

Aligns with `cedar-model-typescript-library@1.0.29`.

### Changed

- Pages integrated and property search by limit and offset rather than by page number, which the terminology server is withdrawing, and reads the paging envelope the server answers with. The published `TypeResults` type still reports each kind's page and page size.
- Shows complete ontology names, term labels and release versions, wrapping them rather than shortening them, including on narrow hosts.
- Scrolls the picker's content within its own area on a short host, rather than painting it behind the Done button.

## [0.1.3] - 2026-11-19

Aligns with `cedar-model-typescript-library@1.0.29`.

### Fixed

- Shows the result kinds the picker knows when a search answer also carries one it does not, instead of refusing the whole answer as invalid.

## [0.1.2] - 2026-11-13

Aligns with `cedar-model-typescript-library@1.0.28`.

- Shows search placeholders in the muted text colour at full opacity, which meets the contrast minimum in every browser.
- States the picker's language on each part it renders, so Firefox and WebKit apply the host's language throughout.

## [0.1.1] - 2026-11-12

Aligns with `cedar-model-typescript-library@1.0.28`.

- Meets WCAG 2.2's 24px minimum target size, reflows the release history at 320 CSS px, and gives each result list semantics and a name button that states whether its detail is open.

### Fixed

- Every target meets WCAG 2.2's 24px minimum. A hierarchy's rows stand 24px apart, each twist is
  24px square and each term 24px tall. A release in the history and the release count on a result
  row are each 24px tall, so a row that carries a count grows from 27px to 33px. Glyphs and text
  keep their sizes.
- On a host narrower than 480px, each release in the history takes two lines: its declared version
  and tag, then its date and hash. The history no longer scrolls sideways at 320 CSS px, and its
  count no longer runs over the column headings beside it.
- The selection's source line and a value set row's line carry their whole text as a title, as the
  lines beside them do.
- The narrowing panel opens above its chip when more room is there than below, as in a short or
  zoomed window, and takes the room on the side it opens.
- Each result is a list item in a list, which holds the row and the history and detail it opens.
  The row's name is a button that opens the detail and states whether it is open, and the release
  count is a second button. A selected row's button says so after its name, in the words of the
  bar's heading. The name is the row's Tab stop, and the focus ring stays on the row. A click
  anywhere on a row opens it and moves focus to its name, a double click chooses it, and Space now
  opens it as Enter does. Nothing visible changes.

## [0.1.0] - 2026-11-09

Aligns with `cedar-model-typescript-library@1.0.27`.

- First public release of `<cedar-embeddable-term-picker>`, a Web Component for choosing what constrains a CEDAR field: an ontology, a branch of one, a class, a value set or a property.
- One search term shows how many matches each kind has, and refining the query updates every count at once. The picker reads from the CEDAR terminology server.
- A host-fonts bundle serves pages that register CEDAR Roboto 400 and 500 themselves. It is about 94 kB smaller gzipped than the standalone bundle.

### Added

- A second bundle, `cedar-embeddable-term-picker.host-fonts.js`, with its own
  `bundle-manifest.host-fonts.json`, for a host page that registers CEDAR Roboto 400 and 500
  itself. It differs from the default bundle only in its font registrar, which registers no
  faces, and it embeds no font at all. It is about 122 kB smaller raw and 94 kB smaller gzipped.
  `npm run build:production` builds both, the size gate holds each to its own ceiling, and the
  package carries both, each verified byte for byte against its manifest.
- A freshness check, `npm run check:fresh`. `npm run build:production` records a content
  fingerprint of each build's sources, configuration, dependency lock and installed CEDAR
  packages, and `npm run bundle` copies it into each bundle's manifest as `provenance`. The check
  fails when either bundle was not made from the current sources, and the browser tests, the
  visual baselines and the packaging step run it before they use the prebuilt output.

### Fixed

- The result tabs follow the ARIA tabs pattern. The shown tab is the only Tab stop, the left and
  right arrows move focus along the strip and wrap at either end, Home and End go to the first and
  last tab, and Enter or Space shows the focused tab, so moving focus fetches nothing. The result
  list is the shown tab's panel. Nothing visible changes.

## [0.1.0-dev.20260915.0ec47d9c] - 2026-09-16 (Nexus)

First Nexus development snapshot for the split CED host. Browser tests accept an isolated port.

### Added

- A distribution. `npm run dist` flattens the build into one classic script with
  esbuild, holds it to a recorded size ceiling raw and gzipped, and stages an npm
  package from those exact bytes, verified afterwards byte for byte. Which registry
  a package belongs to is derived from its version, so a development snapshot
  cannot reach npmjs by forgetting a flag.
- `terminologyBaseUrl`, which is what makes the picker embeddable off the
  terminology server's own origin. Unset, it asks its own origin for `/search`,
  which the development server's proxy answers and no host page does.
- The published type declarations, emitted from `cetp-public-api.ts` and the
  one import-free file it re-exports, so every path a host's compiler follows is
  inside the package.
- The Angular 22 project: a zoneless application registering `<cedar-embeddable-term-picker>`
  as a custom element in shadow DOM, with ESLint, Prettier, the Angular CLI's Vitest
  builder and a GitHub Actions gate.
- A placeholder component carrying the element boundary and nothing else — a `query`
  input, a `cancelled` output, a search box and the four tab names, over no search.
- CEDAR's design values, copied from the CEDAR Embeddable Editor: the type scale and
  brand palettes in `_cee-tokens.scss`, and Roboto at three weights embedded as font
  faces. A `FontRegistrar` component registers them in the document, because browsers
  ignore `@font-face` declared inside a shadow root.
- `_cedar-neutrals.scss`, the surfaces, borders and text colours CEE renders but does
  not collect into a palette, gathered here with each value's source recorded.

### Changed

- The package is publishable: `private: true` is gone, the version is a dated
  development snapshot, and the licence the repository already carried is declared.
  Nothing has been published on either channel yet.
- The compiler checks the declarations in `node_modules` rather than trusting them,
  and keeps Angular's class-field semantics — `skipLibCheck` off and
  `useDefineForClassFields: false`, both of which the CEDAR Embeddable Editor holds.
  Neither produced an error, which is the only time either is cheap to adopt.

### Fixed

- Naming the element in `HTMLElementTagNameMap` made Angular resolve that interface
  as the host element type when checking the component's own host bindings, so
  without an `HTMLElementEventMap` overload the narrowest match for `keydown` became
  the catch-all, `$event` collapsed to `Event`, and the production build failed on
  the Escape handler.
