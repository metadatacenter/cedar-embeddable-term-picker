/**
 * A ceiling on what an embedder downloads.
 *
 * The gate is on the shipped file rather than on Angular's intermediate output,
 * because the shipped file is what the limit is actually about. Both a raw and a
 * gzip figure, because a CDN serves the compressed one and a file: URL serves the
 * raw one, and the two do not move together.
 *
 * Baseline on 2026-08-29: 395,685 raw and 201,618 gzip-9 bytes, at Angular 22.
 * The limits leave headroom deliberately. Raising one is a decision to be taken
 * on evidence and recorded here, not a step in making a build pass.
 *
 * `angular.json`'s `initial` budget gates the same bytes: Angular sums main.js and
 * polyfills.js, which is exactly what make-bundle.mjs concatenates. It therefore carries
 * RAW_LIMIT below as its `maximumError` and no warning band, so the two cannot disagree
 * about the same artifact. Move both together, or neither. Angular cannot gate the gzip
 * figure, which stays this script's alone. The `host-fonts` configuration carries
 * HOST_FONTS_RAW_LIMIT as its own `initial` budget by the same rule.
 */
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ROOT } from './build-output.mjs';
import { BUNDLES, HOST_FONTS_OUT, OUT, readManifest, sha256 } from './make-bundle.mjs';

// 2026-09-18: shared semantic SVG registry and adapters bring the Angular output
// to about 480k raw bytes including the distribution wrapper. Keep the compressed ceiling unchanged (230k); this replaces
// local glyphs and includes only the curated registry, never the full Lucide set.
//
// 2026-09-25: localization. The picker states every string through @ngx-translate/core, the
// library and major version CEE uses, and compiles the English and Hungarian maps into the script
// so that nothing is fetched at runtime. Measured on the shipped file, that took it from 477,236
// to 515,572 raw bytes and from 224,014 to 234,634 gzip-9 bytes: about 13 kB raw for the two maps
// and the rest for the library and the templates that call it. Both ceilings move by the measured
// growth and keep roughly the headroom they had.
//
// 2026-12-07: the fixes from the December audit. Request timeouts, cancelled reads, the checks on
// what a host passes in and on what the server answers, and the cached readings that keep long
// lists fast took the shipped file from 525,080 raw bytes at release 1.0.2 to 530,655, which used
// the raw headroom up. The raw ceiling moves by 15,000 bytes, to about the 14,400 bytes of headroom
// the raise above left, for the audit's remaining fixes. The gzip figure is 208,398 bytes, 31,602
// under its ceiling, which stays where it is.
// 2026-12-07 (follow-up): finishing the remaining audit fixes (host input/output cloning,
// fieldConstraints validation, per-release hierarchy cancellation, grapheme query floor,
// CSP nonce resolution, and property-detail hardening) took the shipped file from 541,159 to
// 545,377 raw bytes (+4,218 raw, +1,296 gzip-9, still 27,434 under the gzip ceiling). Both raw
// ceilings move together by 10,000 bytes to restore ~10 kB of headroom; gzip ceilings stay fixed.
// 2026-12-10: pagination source/duplicate fixes, hierarchy abort/eviction guards, candidate
// continuation past initial total estimates, plainCopy/Localizer/response-validation hardening,
// and collision-free keys took the shipped bundles to 555,927 raw (217,222 gzip-9) and 433,279
// raw (123,617 gzip-9), both >22 kB under their gzip ceilings. Move both raw ceilings by 5,000
// bytes; gzip ceilings stay fixed.
// 2026-12-11: shadow selection telemetry (POST /search/selections), narrowing panel sort
// control (Most matches / Recommended / A-Z), and dim imported provenance cue on non-defining
// fold rows took the shipped bundles to 561,728 raw (218,555 gzip-9) and 439,080 raw
// (124,962 gzip-9), both >21 kB under their gzip ceilings. Move both raw ceilings by 5,000
// bytes; gzip ceilings stay fixed.
// 2026-12-14: Angular 22.3.0 to 22.3.3 took the shipped bundles at 1d98b02 from 563,801 to
// 565,598 raw and from 441,153 to 442,950 raw (+1,797 each), the gzip-9 sizes staying >20 kB
// under their ceilings. Move both raw ceilings by 2,500 bytes; gzip ceilings stay fixed.
// 2026-12-14: ontology-first lookup, expanded constraint details and native search controls
// bring the bundles to 568,745 and 446,096 bytes (+3,147 and +3,146 over the Angular baseline).
// Both share the same search code. Allow 3,000 more raw bytes each to keep similar headroom.
// At 218,775 and 126,922 bytes gzip-9, both retain over 20 kB of compressed headroom.
// 2026-12-16: inline authoring mode, read-only constraint table mode, and per-source exclusions
// editing (with en/hu translations and IRI validation) add ~4.7 kB raw (~1.5 kB gzip-9).
// Move both raw ceilings by 6,000 bytes; gzip ceilings stay fixed with >18 kB headroom.
// 2026-12-18: branch operators (a scope menu beside the depth and a badge on the collapsed row),
// the set-wide choice to include retired terms, and the warning about a retired term while they
// are excluded, with en/hu translations, take Angular's main.js from 573,115 to 583,046 raw bytes
// (+9,931) and from 222,481 to 224,529 gzip-9 bytes. The shipped bundles measure 586,014 and
// 463,374 raw bytes. Move both raw ceilings by 12,000 bytes; gzip ceilings stay fixed with >15 kB
// headroom.
const RAW_LIMIT = 588_500;
const GZIP_LIMIT = 240_000;

// 2026-10-26: the host-fonts bundle, which leaves the CEDAR Roboto faces to its host. Measured on
// the shipped files, it is 395,992 raw and 114,243 gzip-9 bytes, which is 122,317 and 93,500 bytes
// below the default bundle. Those differences are the embedded faces. Its ceilings are the default's
// less those differences, rounded up to the next thousand, so both bundles keep the same headroom.
// Growth anywhere but in the faces reaches both bundles, so a raise for it moves both pairs. Both
// 2026-12-07 raises above, and the 2026-12-14 one, move this raw ceiling by the same amounts.
const HOST_FONTS_RAW_LIMIT = 466_500;
const HOST_FONTS_GZIP_LIMIT = 147_000;

const LIMITS = {
  [OUT]: { raw: RAW_LIMIT, gzip: GZIP_LIMIT },
  [HOST_FONTS_OUT]: { raw: HOST_FONTS_RAW_LIMIT, gzip: HOST_FONTS_GZIP_LIMIT },
};

const format = (bytes) => `${bytes.toLocaleString('en-US')} bytes`;

const angular = JSON.parse(readFileSync(join(ROOT, 'angular.json'), 'utf8'));
const configurations = angular.projects['cedar-embeddable-term-picker'].architect.build.configurations;
const initialBudget = (name) =>
  Number(configurations[name].budgets.find((budget) => budget.type === 'initial')?.maximumError);

let failed = false;

for (const [name, expected] of [
  ['production', RAW_LIMIT],
  ['host-fonts', HOST_FONTS_RAW_LIMIT],
]) {
  const configured = initialBudget(name);
  if (configured !== expected) {
    console.error(
      `  angular.json ${name} initial budget (${format(configured)}) disagrees with check-bundle-size.mjs (${format(expected)}).`,
    );
    failed = true;
  }
}

for (const { out, manifest: manifestPath } of BUNDLES) {
  console.log(`  ${basename(out)}`);
  const bundle = readFileSync(out);
  const manifest = readManifest(manifestPath);

  if (bundle.length !== manifest.bytes) {
    console.error(`  bundle is ${format(bundle.length)} but its manifest says ${format(manifest.bytes)}.`);
    console.error('  Run: npm run bundle');
    process.exit(1);
  }
  if (sha256(bundle) !== manifest.sha256) {
    console.error(`  bundle digest differs from ${basename(manifestPath)}.`);
    console.error('  Run: npm run bundle');
    process.exit(1);
  }

  const gzip = gzipSync(bundle, { level: 9 }).length;

  for (const [label, actual, limit] of [
    ['raw', bundle.length, LIMITS[out].raw],
    ['gzip-9', gzip, LIMITS[out].gzip],
  ]) {
    const headroom = limit - actual;
    if (headroom < 0) {
      console.error(`  ${label}: ${format(actual)} exceeds its ${format(limit)} ceiling by ${format(-headroom)}.`);
      failed = true;
    } else {
      console.log(`  ${label}: ${format(actual)}, ${format(headroom)} under the ceiling.`);
    }
  }
}

process.exit(failed ? 1 : 0);
