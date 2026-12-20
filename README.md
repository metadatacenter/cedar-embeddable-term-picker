# CEDAR Embeddable Term Picker (CETP)

> **Deprecated — moved into [`cedar-embeddable-value-constraint-designer`](https://www.npmjs.com/package/cedar-embeddable-value-constraint-designer).**
>
> `<cedar-embeddable-term-picker>` is now maintained and published as a sibling custom element inside the
> [`cedar-embeddable-value-constraint-designer`](https://github.com/metadatacenter/cedar-embeddable-value-constraint-designer)
> package (CEVCD), alongside `<cedar-embeddable-value-constraint-designer>`. This standalone package will receive no
> further releases.
>
> **Migrating:**
>
> 1. Replace the npm dependency:
>    ```shell
>    npm uninstall cedar-embeddable-term-picker
>    npm install cedar-embeddable-value-constraint-designer
>    ```
> 2. Load `cedar-embeddable-value-constraint-designer.js` (or `cedar-embeddable-value-constraint-designer.host-fonts.js`)
>    instead of `cedar-embeddable-term-picker.js`. The `<cedar-embeddable-term-picker>` tag name, properties, and events
>    remain the same.
> 3. Update TypeScript type imports from `'cedar-embeddable-term-picker'` to `'cedar-embeddable-value-constraint-designer'`.
>
> See the
> [CEDAR Embeddable Value Constraint Designer documentation](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-value-constraint-designer/)
> and
> [Controlled-Term Selections](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-value-constraint-designer/selections/).

[![Test](https://github.com/metadatacenter/cedar-embeddable-term-picker/actions/workflows/test.yml/badge.svg?branch=develop)](https://github.com/metadatacenter/cedar-embeddable-term-picker/actions/workflows/test.yml)

The CEDAR Embeddable Term Picker (CETP) puts vocabulary search and selection
inside a web application. Authors search once across ontologies, branches,
individual terms, value sets, and ontology properties, then choose the entries
their application needs.

A controlled-term field needs more than labels: it must identify which
vocabulary, branch, or set of terms provides its allowed values. CETP lets
authors discover and assemble those definitions visually, preserving the
identifiers and vocabulary versions that make metadata interpretable across
applications.

CETP ships as a standard Web Component for plain HTML or a framework application.
It needs a compatible CEDAR terminology service for search; the host controls
that connection and decides how to apply and store selections.

## How the Components Fit Together

CEDAR provides three components for designing templates, choosing vocabularies,
and collecting metadata:

| Component                                                                                                                                         | Role                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CEDAR Embeddable Designer (CED)](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-designer/)                                     | Authors templates and reusable elements, including their fields, structure, constraints, and defaults. The included Field Designer authors standalone fields.                       |
| [CEDAR Embeddable Value Constraint Designer (CEVCD)](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-value-constraint-designer/) | Authors standalone value constraints and provides `<cedar-embeddable-term-picker>` for searching vocabularies, selecting field constraints, default terms, and ontology properties. |
| [CEDAR Embeddable Editor (CEE)](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-editor/)                                         | Renders a template for metadata entry or read-only display and returns the resulting metadata instance.                                                                             |

In a typical workflow, an author designs a template in CED and uses CETP to
choose its controlled vocabularies and default terms. CED applies those
selections to the field definition. The host stores the template and supplies
a selected version to CEE, which collects the metadata instance the host saves.

Each component is a separate package. A host using CED loads CETP and configures
the designer's terminology endpoint; CED manages its embedded pickers. CEE also
provides CED's form preview, and its included CEF widget supplies individual
field controls. The host owns authentication, template version choices, and
saving templates and instances.

CETP can also be embedded independently: the host receives selections and
decides how to apply them. A host filling an existing template needs only CEE,
whose controlled-term fields perform their own lookup through the configured
terminology service. See
[Your First Embedded Designer](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-designer/first-designer/)
to use the picker within template authoring and
[Your First Embedded Editor](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-editor/first-editor/)
to collect metadata from the resulting template.

## Documentation

Documentation for `<cedar-embeddable-term-picker>` now lives under the
[CEDAR Embeddable Value Constraint Designer documentation](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-value-constraint-designer/),
covering installation, service requirements, constraint sets, default terms,
properties, vocabulary versions, configuration, and appearance.

[Your First Embedded Value Constraint Designer](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-value-constraint-designer/first-designer/)
builds a working page connected to your terminology service.
[Controlled-Term Selections](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-value-constraint-designer/selections/)
explains the inputs and events a host uses.

## Installing

Stable releases are published on npm as
[`cedar-embeddable-term-picker`](https://www.npmjs.com/package/cedar-embeddable-term-picker):

```shell
npm install cedar-embeddable-term-picker
```

To check the current stable release:

```shell
npm view cedar-embeddable-term-picker version
```

The package contains `cedar-embeddable-term-picker.js`, the self-contained bundle,
and TypeScript declarations for the element and selection types. Copy the bundle
to the application's static assets and load it with a regular `<script>` tag.
It is a classic script, not an ES module. The host does not need to install Angular.

### Hosts That Already Supply CEDAR Fonts

The default bundle includes CEDAR Roboto 400 and 500. Hosts that already register
those fonts globally can instead load `cedar-embeddable-term-picker.host-fonts.js`.
Both variants register the same element and API; load only one. The host-font
variant falls back to the configured font stack when the faces are absent.

## Embedding

The example assumes your application proxies `/terminology/` to a compatible
CEDAR terminology server. Configure that proxy first, or use your deployment's
absolute service base URL:

```html
<cedar-embeddable-term-picker></cedar-embeddable-term-picker>

<script src="/assets/cedar-embeddable-term-picker.js"></script>
<script type="module">
  await customElements.whenDefined('cedar-embeddable-term-picker');
  const picker = document.querySelector('cedar-embeddable-term-picker');

  picker.terminologyBaseUrl = new URL('/terminology/', location.origin).href;
  picker.termTypes = ['ontology', 'branch', 'class', 'valueSet'];
  picker.constraintSet = { constraints: [], actions: [] };
  picker.addEventListener('constraintsSelected', (event) => {
    console.log('Selected constraints:', event.detail);
  });
  picker.addEventListener('cancelled', () => {
    console.log('Keep the host’s previous constraints.');
  });
  picker.query = 'melanoma';
</script>
```

Set properties after `customElements.whenDefined()`, with the service and
selection settings before the query. Arrays, objects, and numbers must be
JavaScript properties, rather than HTML attributes.

Keep the element in the document while it is in use. Angular Elements destroys
the picker ten milliseconds after its element leaves the document. Attached
again, the element starts a new picker with default settings and an empty
draft, and neither the properties set earlier nor the element's attributes
reach it, so the host sets them again. A move that detaches and reattaches the
element in one task, such as `appendChild` to another parent, keeps the picker
as it was.

The picker uses the CEDAR terminology server's version-aware search API, not
BioPortal directly. An older deployment providing only metadata-entry
autocomplete is insufficient. Without `terminologyBaseUrl`, requests go to
the host page's own origin. The base can be an absolute `http` or `https` URL,
or a path such as `/terminology/`. The picker reports any other value, and a URL
with credentials, a query or a fragment, as a configuration error. A separate
origin needs CORS support; keep upstream credentials on the server. A request
the server has not answered after 30 seconds ends, and the picker says that the
server did not answer.

### Selection reporting

Set `picker.disableSelectionTelemetry = true` before use to suppress selection
reports while keeping search available. By default the picker sends selected
sources, query text, term identifiers where applicable, displayed positions and
an ephemeral picker token to the configured terminology server. The token
changes when the endpoint changes. A selection does not establish that a host
saved the artifact. Narrowing ranks are zero-based in the list at the time of
the click. Filtered and alphabetical choices are marked as narrowed so they
stay out of unrestricted popularity counts.

### Hosts with a Content Security Policy

A page whose Content Security Policy refuses inline styles has to give the
picker a nonce. The picker's styles are `<style>` elements in its shadow root,
and the default bundle registers its fonts with one more `<style>` element in
the document's head. Angular adds the nonce to each of them when an element in
the page's `<body>` carries it in an `ngCspNonce` attribute. The picker element
itself can carry it:

```html
<cedar-embeddable-term-picker ngCspNonce="NONCE"></cedar-embeddable-term-picker>
```

`NONCE` stands for the value the page's policy names. Angular reads the
attribute once, when the first picker on the page starts, so it must be in the
page by then. Angular looks only inside the body, and an `ngCspNonce` on
`<body>` itself is not found.

Beside the nonce in `style-src`, the policy has to admit four things:

- the bundle in `script-src`, with the host's own scripts, such as the inline
  setup script above;
- `data:` in `font-src`, because the default bundle embeds its fonts as `data:`
  URLs (the host-fonts bundle registers no fonts);
- `data:` in `img-src`, because the search field's clear button is a `data:`
  image;
- the terminology server in `connect-src`.

The browser tests run the picker under this policy, which admits it with
nothing refused:

```text
default-src 'none'; script-src 'self'; style-src 'nonce-NONCE'; font-src data:; img-src data:; connect-src 'self'
```

## Constraints and Selections

One query updates result counts across all enabled categories. The author adds
entries to a draft table, reviews them, and presses **Done** to return the full
set. The host owns its original set until that result is applied.

| Event                 | Meaning                                                           |
| --------------------- | ----------------------------------------------------------------- |
| `constraintsChanged`  | The in-progress draft changed; there is no completed-set payload. |
| `constraintsSelected` | **Done** returns `{ constraints, actions }`.                      |
| `cancelled`           | The host can close the picker without applying the draft.         |

The picker dispatches each event on its element. No event bubbles or crosses a
shadow root, so listen on the element rather than on an ancestor.
`constraintsChanged` follows the author's edits only: the draft a host sets
through `constraintSet` raises none.

Preserve both constraints and actions, including identifiers, source information,
and pinned versions. Existing exclusions and result-position actions are retained;
their authoring controls and constraint reordering are not available in this
release. Serialization belongs to the host's model library.

A branch constraint can carry an `operator`, which sets the terms of the branch
a field accepts. `is-a`, the default when the operator is absent, accepts the
root and its descendants. `descendant-of` accepts the descendants alone, and
`descendant-leaf` accepts only the descendants that have no children. A set can
carry `includeInactive: true` to accept terms their ontology marks retired or
obsolete. Without it, the field accepts none. The picker writes neither member
at its default, and sends both to the terminology server when it searches within
a field's constraints.

`termTypes` chooses among `ontology`, `branch`, `class`, `valueSet`, and `property`.
Omitted, it enables all five in `constraints` mode, every kind but `property` in
`constraint` mode, and `class` alone in `term` mode. An empty array enables none. `maximumTerms` is an
optional positive whole-number limit on table entries. A whole ontology counts
as one entry.

For an individual default term, use a fresh picker with `selectionMode = 'term'`,
supply the field's set through `fieldConstraints`, and listen for `selected`.
A set with no constraints leaves the search to `sources`. A set whose constraints
the search can take none of, such as an ontology with no acronym, is refused as
invalid rather than searched more widely.
Leave `termTypes` and `maximumTerms` unset. Term mode chooses one term and never
shows the table. A `selectionMode` other than the three modes is read as
`constraints`. The search respects the field's constraints, but the host should
verify the chosen default against the current field before applying it.

Property selection uses `termTypes = ['property']`. Returned properties are
distinct from class/value constraints; the host decides where to store them.
Property lookup requires extracted property data in the terminology server's
versioned store.

See [Controlled-Term Selections](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-value-constraint-designer/selections/)
for result shapes, vocabulary and version scopes, and compatibility with earlier
single-selection integrations.

## Appearance and Language

Set `language` to `en` or `hu`, as a property or attribute. A tag with a
region, such as `hu-HU` from `navigator.language`, is read by its language.
English is the default, and the language for any other value. Language can change at runtime, and multiple pickers can use different
languages and service URLs. Server-provided vocabulary labels are not translated.

The component uses Shadow DOM. Its supported CSS custom properties let a host
adjust colors, fonts, and text size without styling private component selectors.
Set them on the element or on any ancestor, such as a theme container. A value
on the element wins over an inherited one:

```css
cedar-embeddable-term-picker {
  --cetp-color-primary: #0f7686;
  --cetp-font-size: 14px;
}
```

[Configuration and Appearance](https://metadatacenter.readthedocs.io/en/latest/cedar-embeddable-value-constraint-designer/configuration/)
lists all settings and style properties, explains framework integration, and
provides service troubleshooting guidance.

## TypeScript

The package exports declarations for the element and its selection data:

```typescript
import type { CedarEmbeddableTermPickerElement } from 'cedar-embeddable-term-picker';

await customElements.whenDefined('cedar-embeddable-term-picker');
const picker = document.querySelector('cedar-embeddable-term-picker') as CedarEmbeddableTermPickerElement;
picker.language = 'en';
```

These are type-only imports. Load the classic script for element registration;
it exports no runtime constructors or helpers.

## Developing the Component

For source builds, use the Node version in `.nvmrc`:

```shell
nvm use
npm ci
npm run dist
```

`npm start` runs the development host on port 4500. `npm run test:ci` runs the
main checks; `npm run test:visual` runs the visual baselines. These are contributor
commands; embedding the published package requires no component build.

[Development notes](https://github.com/metadatacenter/cedar-embeddable-term-picker/blob/develop/docs/development.md)
cover source setup, testing, and coordinated host builds. Within a CEDAR checkout,
use `cedarcli build frontends` for a local source build and deployment, or
`cedarcli test frontends` for the source build and checks. The reactor supplies
current local dependencies automatically.

The package also includes `integration.mjs` for coordinated Angular builds with
matching runtime dependencies. Ordinary embeds use the self-contained script
above.

## License

[BSD 2-Clause](https://github.com/metadatacenter/cedar-embeddable-term-picker/blob/develop/license.txt).
