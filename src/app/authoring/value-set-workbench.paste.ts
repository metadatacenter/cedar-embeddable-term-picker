import { trimIriInputPadding } from './iri-syntax';
import type { ClassConstraint, ControlledTermConfig } from './field';
import {
  WORKBENCH_LIMITS,
  createExplicitTermConstraint,
  isExplicitTerm,
  utf8ByteLength,
  validateCellText,
  validateCodedTermIri,
} from './value-set-workbench.model';

export type PasteRowIssueCode =
  | 'missingIri'
  | 'invalidIri'
  | 'unsafeScheme'
  | 'iriTooLong'
  | 'missingLabel'
  | 'labelTooLong'
  | 'missingSource'
  | 'sourceTooLong'
  | 'formulaLike'
  | 'controlChars'
  | 'invalidTermType'
  | 'ambiguousColumns'
  | 'malformedQuotes'
  | 'duplicateInPaste'
  | 'conflictingDuplicate'
  | 'alreadyInWorkingCopy';

export interface PasteRowIssue {
  readonly line: number;
  readonly code: PasteRowIssueCode;
  readonly rawPreview: string;
  readonly firstLine?: number;
}

export interface ParsedCodedTermRow {
  readonly line: number;
  readonly constraint: ClassConstraint;
}

export interface CodedPasteResult {
  readonly fatalError: 'empty' | 'tooLarge' | 'tooManyRows' | 'literalListNotAllowed' | null;
  readonly headerDetected: boolean;
  readonly validRows: readonly ParsedCodedTermRow[];
  readonly duplicates: readonly PasteRowIssue[];
  readonly errors: readonly PasteRowIssue[];
  readonly totalDataLines: number;
}

export interface LiteralPasteResult {
  readonly fatalError: 'empty' | 'tooLarge' | 'tooManyRows' | null;
  readonly validLabels: readonly string[];
  readonly duplicates: readonly { readonly line: number; readonly label: string }[];
  readonly errors: readonly PasteRowIssue[];
}

const H_LABEL = /^(label|pref_?label|preferredlabel|term|name|rdfs:label)$/;
const H_IRI = /^(@?id|[iu]ri|term_?[iu]ri)$/;
const H_SRC = /^(source|ontology(_?id)?|acronym|vocabulary)$/;
const H_TYPE = /^(type|term_?type)$/;

const previewLine = (raw: string): string => {
  const c = raw.replace(/\s+/g, ' ').trim();
  return c.length > 80 ? `${c.slice(0, 77)}…` : c;
};

function splitLine(line: string, delim: '\t' | ',' | '|'): { cells: string[]; badQuotes: boolean } {
  if (delim !== ',') return { cells: line.split(delim).map((c) => c.trim()), badQuotes: false };
  const cells: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"' && !cur.trim()) {
      q = true;
      cur = '';
    } else if (ch === ',') {
      cells.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (q) return { cells: [], badQuotes: true };
  cells.push(cur.trim());
  return { cells, badQuotes: false };
}

function detectHeader(cells: readonly string[]) {
  let label = -1,
    iri = -1,
    source = -1,
    termType = -1;
  cells.forEach((raw, idx) => {
    const k = raw.trim().toLowerCase().replace(/\s+/g, '');
    if (label < 0 && H_LABEL.test(k)) label = idx;
    else if (iri < 0 && H_IRI.test(k)) iri = idx;
    else if (source < 0 && H_SRC.test(k)) source = idx;
    else if (termType < 0 && H_TYPE.test(k)) termType = idx;
  });
  return label >= 0 && iri >= 0 ? { label, iri, source, termType } : null;
}

const cellCode = (raw: string, empty: PasteRowIssueCode, tooLong: PasteRowIssueCode): PasteRowIssueCode | null => {
  const iss = validateCellText(raw);
  return iss === 'empty' ? empty : iss === 'tooLong' ? tooLong : iss;
};

const nonEmptyLines = (raw: string) =>
  raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((text, i) => ({ line: i + 1, text }))
    .filter(({ text }) => text.trim().length > 0);

export function parseCodedTermPaste(
  rawText: string,
  options?: { readonly defaultSource?: string; readonly existingConstraints?: readonly ControlledTermConfig[] },
): CodedPasteResult {
  const fail = (fatalError: CodedPasteResult['fatalError']): CodedPasteResult => ({
    fatalError,
    headerDetected: false,
    validRows: [],
    duplicates: [],
    errors: [],
    totalDataLines: 0,
  });
  if (!rawText?.trim()) return fail('empty');
  if (utf8ByteLength(rawText) > WORKBENCH_LIMITS.maxPasteBytes) return fail('tooLarge');

  const numbered = nonEmptyLines(rawText);
  if (!numbered.length) return fail('empty');
  if (numbered.length > WORKBENCH_LIMITS.maxPasteRows + 1) return fail('tooManyRows');

  const firstText = numbered[0]!.text;
  const delim = firstText.includes('\t') ? '\t' : firstText.includes('|') ? '|' : firstText.includes(',') ? ',' : null;
  if (!delim) {
    return {
      fatalError: 'literalListNotAllowed',
      headerDetected: false,
      validRows: [],
      duplicates: [],
      errors: numbered
        .slice(0, WORKBENCH_LIMITS.maxPasteRows)
        .map(({ line, text }) => ({ line, code: 'missingIri', rawPreview: previewLine(text) })),
      totalDataLines: numbered.length,
    };
  }

  const first = splitLine(firstText, delim);
  const header = first.badQuotes ? null : detectHeader(first.cells);
  const data = header ? numbered.slice(1) : numbered;
  if (!data.length) return fail('empty');
  if (data.length > WORKBENCH_LIMITS.maxPasteRows) return fail('tooManyRows');

  const cols = header ?? { label: 0, iri: 1, source: 2, termType: 3 };
  const maxCols = header ? first.cells.length : 4;
  const fallbackSrc = (options?.defaultSource ?? '').trim();
  const existing = new Set((options?.existingConstraints ?? []).filter(isExplicitTerm).map((c) => c.sourceId));
  const seen = new Map<string, { line: number; label: string; source: string; termType: string }>();
  const validRows: ParsedCodedTermRow[] = [],
    duplicates: PasteRowIssue[] = [],
    errors: PasteRowIssue[] = [];

  for (const { line, text } of data) {
    const p = splitLine(text, delim);
    if (p.badQuotes || p.cells.length > maxCols) {
      errors.push({ line, code: p.badQuotes ? 'malformedQuotes' : 'ambiguousColumns', rawPreview: previewLine(text) });
      continue;
    }
    const rawLabel = cols.label >= 0 ? (p.cells[cols.label] ?? '') : '';
    const rawIri = cols.iri >= 0 ? (p.cells[cols.iri] ?? '') : '';
    const rawSrc = (cols.source >= 0 ? (p.cells[cols.source] ?? '') : '') || fallbackSrc;
    const rawType = cols.termType >= 0 ? (p.cells[cols.termType] ?? '') : '';
    const iriIss = validateCodedTermIri(rawIri);
    const code: PasteRowIssueCode | null =
      (iriIss === 'empty' ? 'missingIri' : iriIss === 'tooLong' ? 'iriTooLong' : iriIss) ??
      cellCode(rawLabel, 'missingLabel', 'labelTooLong') ??
      cellCode(rawSrc, 'missingSource', 'sourceTooLong') ??
      (rawType && rawType !== 'OntologyClass' && rawType !== 'Value' ? 'invalidTermType' : null);
    if (code) {
      errors.push({ line, code, rawPreview: previewLine(text) });
      continue;
    }
    const iri = trimIriInputPadding(rawIri);
    const label = rawLabel.trim();
    const source = rawSrc.trim();
    const termType: 'OntologyClass' | 'Value' = rawType === 'Value' ? 'Value' : 'OntologyClass';
    const prior = seen.get(iri);
    if (prior) {
      const same = prior.label === label && prior.source === source && prior.termType === termType;
      (same ? duplicates : errors).push({
        line,
        code: same ? 'duplicateInPaste' : 'conflictingDuplicate',
        firstLine: prior.line,
        rawPreview: previewLine(text),
      });
      continue;
    }
    seen.set(iri, { line, label, source, termType });
    if (existing.has(iri)) {
      duplicates.push({ line, code: 'alreadyInWorkingCopy', rawPreview: previewLine(text) });
      continue;
    }
    validRows.push({ line, constraint: createExplicitTermConstraint({ label, iri, source, termType }) });
  }
  return { fatalError: null, headerDetected: !!header, validRows, duplicates, errors, totalDataLines: data.length };
}

export function parseLiteralListPaste(rawText: string, existingOptions: readonly string[] = []): LiteralPasteResult {
  const fail = (fatalError: LiteralPasteResult['fatalError']): LiteralPasteResult => ({
    fatalError,
    validLabels: [],
    duplicates: [],
    errors: [],
  });
  if (!rawText?.trim()) return fail('empty');
  if (utf8ByteLength(rawText) > WORKBENCH_LIMITS.maxPasteBytes) return fail('tooLarge');
  const numbered = nonEmptyLines(rawText);
  if (!numbered.length) return fail('empty');
  if (numbered.length > WORKBENCH_LIMITS.maxPasteRows) return fail('tooManyRows');

  const seen = new Set(existingOptions.map((item) => item.trim()));
  const validLabels: string[] = [],
    duplicates: { line: number; label: string }[] = [],
    errors: PasteRowIssue[] = [];
  for (const { line, text } of numbered) {
    const code = cellCode(text, 'missingLabel', 'labelTooLong');
    if (code) errors.push({ line, code, rawPreview: previewLine(text) });
    else if (seen.has(text.trim())) duplicates.push({ line, label: text.trim() });
    else {
      seen.add(text.trim());
      validLabels.push(text.trim());
    }
  }
  return { fatalError: null, validLabels, duplicates, errors };
}
