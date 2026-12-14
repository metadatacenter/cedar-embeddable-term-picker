import { JsonSourcePolicy } from './field';
import type { CetpFieldCodec } from '../cetp-public-api';
import type { Field } from './field';
import {
  SUPPORTED_ACTION_NAMES,
  WORKBENCH_LIMITS,
  ValueSetWorkingCopy,
  WorkbenchSourceOrigin,
  classifyFieldValueSetKind,
  cloneConstraintSet,
  createWorkingCopyFromField,
  findUnsupportedAction,
  utf8ByteLength,
  validateCodedTermIri,
} from './value-set-workbench.model';

const FIELD_TYPE = 'https://schema.metadatacenter.org/core/TemplateField';

export type ImportFailureCode =
  | 'empty'
  | 'tooLarge'
  | 'invalidJson'
  | 'notStandaloneField'
  | 'unsupportedAction'
  | 'incompatibleLiteralField'
  | 'incompatibleFieldType'
  | 'unreadableField';

export type StandaloneFieldImportResult =
  | { readonly ok: true; readonly field: Field; readonly workingCopy: ValueSetWorkingCopy }
  | { readonly ok: false; readonly code: ImportFailureCode; readonly detail?: string };

export type DraftExportResult =
  | {
      readonly ok: true;
      readonly artifact: Record<string, unknown>;
      readonly jsonText: string;
      readonly filename: string;
    }
  | {
      readonly ok: false;
      readonly code: 'nameRequired' | 'unsupportedAction' | 'serializationFailed' | 'schemaInvalid';
      readonly detail?: string;
    };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function importStandaloneControlledField(
  source: string | Record<string, unknown>,
  codec: CetpFieldCodec | undefined,
  origin: WorkbenchSourceOrigin = 'imported-json',
): StandaloneFieldImportResult {
  const isStr = typeof source === 'string';
  if (isStr && !source.trim()) return { ok: false, code: 'empty' };
  if (!isStr && !isObj(source)) return { ok: false, code: 'invalidJson' };

  const rawText = isStr ? source : JsonSourcePolicy.stringify(source);
  if (utf8ByteLength(rawText) > WORKBENCH_LIMITS.maxImportBytes) return { ok: false, code: 'tooLarge' };

  let rawObj: unknown = source;
  if (isStr) {
    try {
      rawObj = JsonSourcePolicy.parse(source);
    } catch (e) {
      return { ok: false, code: 'invalidJson', detail: errMsg(e) };
    }
  }
  if (!isObj(rawObj)) return { ok: false, code: 'invalidJson' };
  if (rawObj['@type'] !== FIELD_TYPE) return { ok: false, code: 'notStandaloneField' };

  const vc = rawObj['_valueConstraints'];
  if (isObj(vc) && vc['actions'] != null) {
    if (!Array.isArray(vc['actions'])) return { ok: false, code: 'unsupportedAction', detail: String(vc['actions']) };
    for (const e of vc['actions']) {
      const a = isObj(e) ? e['action'] : undefined;
      if (typeof a !== 'string' || !SUPPORTED_ACTION_NAMES.has(a)) {
        return { ok: false, code: 'unsupportedAction', detail: typeof a === 'string' && a ? a : '(missing)' };
      }
    }
  }

  let field: Field;
  try {
    if (!codec) return { ok: false, code: 'unreadableField' };
    field = { ...codec.read(rawText), id: 0, defaultValue: { kind: 'none' } };
  } catch (e) {
    return { ok: false, code: 'unreadableField', detail: errMsg(e) };
  }
  const kind = classifyFieldValueSetKind(field.type);
  if (kind !== 'controlled') {
    return {
      ok: false,
      code: kind === 'literal' ? 'incompatibleLiteralField' : 'incompatibleFieldType',
      detail: field.type,
    };
  }
  const bad = findUnsupportedAction(field.controlledTermConstraints?.actions);
  if (bad) return { ok: false, code: 'unsupportedAction', detail: bad.action };
  return { ok: true, field, workingCopy: createWorkingCopyFromField(field, origin) };
}

export function exportWorkingCopyAsDraftField(
  workingCopy: ValueSetWorkingCopy,
  codec: CetpFieldCodec | undefined,
): DraftExportResult {
  const name = workingCopy.name.trim();
  if (!name) return { ok: false, code: 'nameRequired' };

  const constraints = cloneConstraintSet({
    constraints: [...workingCopy.constraints],
    actions: [...workingCopy.actions],
  });
  const bad = findUnsupportedAction(constraints.actions);
  if (bad) return { ok: false, code: 'unsupportedAction', detail: bad.action };

  const p = workingCopy.sourceProvenance;
  const origin =
    p.hasDurableProvenance && p.fieldAtId && validateCodedTermIri(p.fieldAtId) === null ? p.fieldAtId : null;
  if (!codec) return { ok: false, code: 'serializationFailed' };
  try {
    const artifact = codec.write({
      name,
      description: workingCopy.description.trim(),
      derivedFrom: origin,
      constraints,
    });
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    return {
      ok: true,
      artifact,
      jsonText: JSON.stringify(artifact, null, 2),
      filename: `${slug || 'value-set-field'}.draft.json`,
    };
  } catch (e) {
    return { ok: false, code: 'serializationFailed', detail: errMsg(e) };
  }
}
