import { integrationFiles } from './build-integration.mjs';
/**
 * What the published package contains, and which registry it belongs to.
 *
 * Shared by the staging step and the verification step so the two cannot
 * disagree about either question.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import ts from 'typescript';
import { ROOT } from './build-output.mjs';
import { checkBundle } from './check-bundle-fresh.mjs';
import { BUNDLES } from './make-bundle.mjs';

export const TYPES_ROOT = join(ROOT, 'dist-types');
export const TYPES = join(TYPES_ROOT, 'cetp-public-api.d.ts');
/** What the public API's declaration is called in the package. */
export const PACKAGE_TYPES = 'cedar-embeddable-term-picker.d.ts';
export const TARGET = join(ROOT, 'dist-npm/cedar-embeddable-term-picker');

/**
 * Every declaration the public API reaches, by its path in the package.
 *
 * CEE's package carries a single declaration because its contract is one import-free file. The
 * picker's contract is a discriminated union of hit shapes that the component itself uses, so a
 * copy for the package would be a second copy to keep in step. The public API names files beside
 * it instead, and every file it reaches travels with it, followed import by import rather than
 * listed: a list left out a file the declarations named, and the package shipped an import no
 * host could resolve.
 *
 * An import of a package is refused. The package declares no dependencies, so a host has nothing
 * to resolve it against, and one type taken from the model library was all it took to break every
 * TypeScript host that had not installed the library.
 */
export function publicDeclarations(root = TYPES_ROOT) {
  const found = new Map();
  const visit = (file) => {
    const name = relative(root, file).split('\\').join('/');
    if (found.has(name)) return;
    if (!existsSync(file)) {
      throw new Error(`the published declarations name ${name}, which the public build did not emit.`);
    }
    const text = readFileSync(file, 'utf8');
    found.set(name, Buffer.from(text));
    // The compiler's own reading of what the file imports, so text in a comment is not taken for one.
    for (const { fileName: specifier } of ts.preProcessFile(text, true, true).importedFiles) {
      if (!specifier.startsWith('.')) {
        throw new Error(
          `${name} imports ${specifier}, which the package does not carry.\n  Declare the type in this repository instead.`,
        );
      }
      const target = normalize(join(dirname(file), specifier.replace(/\.js$/, '')));
      if (relative(root, target).startsWith('..')) {
        throw new Error(`${name} imports ${specifier}, outside the package.`);
      }
      visit(`${target}.d.ts`);
    }
  };
  visit(join(root, 'cetp-public-api.d.ts'));
  return Object.fromEntries(
    [...found].map(([name, bytes]) => [name === 'cetp-public-api.d.ts' ? PACKAGE_TYPES : name, bytes]),
  );
}

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/**
 * The two channels the picker publishes on, and which one a version selects.
 *
 * A development snapshot goes to the CEDAR Nexus under the `@org.metadatacenter`
 * scope; a release goes to public npmjs unscoped. The channel is derived from the
 * version rather than passed at publish time, so a snapshot cannot be published
 * as a release by forgetting a flag. The scope is what makes selective resolution
 * possible: npm routes by scope, so an embedding application can take this one
 * package from Nexus while everything else comes from npmjs.
 */
const NEXUS_REGISTRY = 'https://nexus.bmir.stanford.edu/repository/npm-cedar/';
const DEV_VERSION = /-dev\./;

export function packageMetadata(rootPackage = readJson(join(ROOT, 'package.json'))) {
  const isDev = DEV_VERSION.test(rootPackage.version);
  return {
    name: isDev ? '@org.metadatacenter/cedar-embeddable-term-picker' : 'cedar-embeddable-term-picker',
    version: rootPackage.version,
    description: rootPackage.description,
    // The bundle is a side-effecting script that registers a custom element and
    // exports nothing, so `main` is a courtesy and `types` is what a host imports
    // the element's and the constraints' types from. The declaration also carries the `HTMLElementTagNameMap`
    // entry that makes `document.querySelector('cedar-embeddable-term-picker')` typed.
    main: 'cedar-embeddable-term-picker.js',
    types: PACKAGE_TYPES,
    sideEffects: ['./cedar-embeddable-term-picker.js', './cedar-embeddable-term-picker.host-fonts.js'],
    exports: {
      '.': {
        types: `./${PACKAGE_TYPES}`,
        default: './cedar-embeddable-term-picker.js',
      },
      './cedar-embeddable-term-picker.js': './cedar-embeddable-term-picker.js',
      './host-fonts': './cedar-embeddable-term-picker.host-fonts.js',
      './cedar-embeddable-term-picker.host-fonts.js': './cedar-embeddable-term-picker.host-fonts.js',
      './integration': './integration.mjs',
      './integration.mjs': './integration.mjs',
      './package.json': './package.json',
    },
    files: [
      'integration.mjs',
      'integration-manifest.json',
      'integration-licenses.txt',
      'cedar-embeddable-term-picker.js',
      'cedar-embeddable-term-picker.host-fonts.js',
      PACKAGE_TYPES,
      // The declarations the public API reaches, which `publicDeclarations` follows. The staged
      // package is checked to hold exactly the files this build produces, so the folder holds
      // nothing else.
      'search/',
      'bundle-manifest.json',
      'bundle-manifest.host-fonts.json',
      'README.md',
      'CHANGELOG.md',
      'license.txt',
    ],
    // A release carries no publishConfig, so it goes to registry.npmjs.org under
    // `latest`. A snapshot names Nexus here, so the destination cannot be lost by
    // forgetting a flag. The tag still has to be passed on the command line.
    ...(isDev ? { publishConfig: { registry: NEXUS_REGISTRY, tag: 'dev' } } : {}),
    repository: { type: 'git', url: 'git+https://github.com/metadatacenter/cedar-embeddable-term-picker.git' },
    keywords: ['metadata', 'CEDAR', 'ontology', 'terminology', 'picker', 'Web Component'],
    author: 'Metadata Center',
    license: 'BSD-2-Clause',
    bugs: { url: 'https://github.com/metadatacenter/cedar-embeddable-term-picker/issues' },
    homepage: 'https://github.com/metadatacenter/cedar-embeddable-term-picker#readme',
  };
}

/**
 * One bundle and its manifest, refused if they do not agree or if the bundle was not built from
 * the current sources. Staging a stale bundle would publish bytes the current sources do not produce.
 */
function readBundle(target) {
  const manifest = checkBundle(target);
  return { bundle: readFileSync(target.out), manifest };
}

/**
 * Refuse a host-fonts bundle that still declares a font face.
 *
 * Both bundles are built from the same sources and differ only in the font registrar, so the
 * host-fonts bundle must declare no face and must be the smaller of the two. The picker draws
 * its icons as inline SVG, so the host-fonts bundle has no face of any kind to keep.
 */
export function assertHostFontsBundle(bundle, hostFontsBundle) {
  if (hostFontsBundle.includes(Buffer.from('@font-face'))) {
    throw new Error('the host-fonts bundle declares a font face.\n  Run: npm run build:production && npm run bundle');
  }
  if (hostFontsBundle.length >= bundle.length) {
    throw new Error(
      'the host-fonts bundle is no smaller than the default one.\n  Run: npm run build:production && npm run bundle',
    );
  }
}

const FORBIDDEN_PACKAGE_METADATA_MARKERS = [
  '"devDependencies"',
  'devDependencies:',
  '"publishConfig"',
  'publishConfig:',
  '"allowScripts"',
  'allowScripts:',
  '"test:ci"',
  'nexus.bmir.stanford.edu',
  '@org.metadatacenter/cedar-design-tokens',
];

/**
 * Refuse a compiled bundle that embeds `package.json` metadata or repeats the package version
 * literal, which breaks platform-release byte-equivalence verification.
 */
export function assertNoEmbeddedPackageMetadata(bundle, label, version) {
  for (const marker of FORBIDDEN_PACKAGE_METADATA_MARKERS) {
    if (bundle.includes(Buffer.from(marker))) {
      throw new Error(
        `the ${label} bundle embeds package.json metadata (${marker}). Import only \`{ version }\` from package.json.`,
      );
    }
  }
  if (version) {
    const literal = Buffer.from(JSON.stringify(version));
    let count = 0;
    let offset = 0;
    while ((offset = bundle.indexOf(literal, offset)) !== -1) {
      count++;
      offset += literal.length;
    }
    if (count > 1) {
      throw new Error(
        `the ${label} bundle reports version ${version} ${count} times (maximum 1). Import only \`{ version }\` from package.json.`,
      );
    }
  }
}

/**
 * Both bundles and their manifests, refused if a pair disagrees, if either is stale, or if the
 * host-fonts bundle declares a face.
 */
export function assertSourceBundles() {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const [standalone, hostFonts] = BUNDLES.map(readBundle);
  assertHostFontsBundle(standalone.bundle, hostFonts.bundle);
  assertNoEmbeddedPackageMetadata(standalone.bundle, 'standalone', version);
  assertNoEmbeddedPackageMetadata(hostFonts.bundle, 'host-fonts', version);
  if (!existsSync(TYPES)) {
    throw new Error('the published declarations are missing.\n  Run: npm run types:public');
  }
  return { standalone, hostFonts };
}

const manifestBytes = (manifest) => Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);

/** Every file the staged package should contain, by name. */
export function expectedFiles() {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const { standalone, hostFonts } = assertSourceBundles();
  const integration = integrationFiles();
  if (integration['integration.mjs']) {
    assertNoEmbeddedPackageMetadata(integration['integration.mjs'], 'integration', version);
  }
  return {
    ...integration,
    'cedar-embeddable-term-picker.js': standalone.bundle,
    'cedar-embeddable-term-picker.host-fonts.js': hostFonts.bundle,
    ...publicDeclarations(),
    'bundle-manifest.json': manifestBytes(standalone.manifest),
    'bundle-manifest.host-fonts.json': manifestBytes(hostFonts.manifest),
    'README.md': readFileSync(join(ROOT, 'README.md')),
    'CHANGELOG.md': readFileSync(join(ROOT, 'CHANGELOG.md')),
    'license.txt': readFileSync(join(ROOT, 'license.txt')),
    'package.json': Buffer.from(`${JSON.stringify(packageMetadata(), null, 2)}\n`),
  };
}
