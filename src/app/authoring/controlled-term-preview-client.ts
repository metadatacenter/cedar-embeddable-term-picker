import { verifySemantic } from './verify';
import {
  classifyMembershipVerdict,
  emptySampleState,
  MembershipVerdict,
  parseIntegratedSearchResponse,
  PreviewSampleState,
  SerializedValueConstraints,
} from './controlled-term-preview';

export const PREVIEW_PAGE_SIZE = 10;
export const PREVIEW_MAX_RESULTS = 1000;
export const PREVIEW_DEBOUNCE_MS = 250;
export const PREVIEW_TIMEOUT_MS = 10_000;

export interface SampleFetchOptions {
  readonly query: string;
  readonly offset: number;
  readonly limit?: number;
  readonly language?: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface VerifyPreviewOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

function combineSignals(
  caller: AbortSignal | undefined,
  timeoutMs: number,
): {
  readonly combined: AbortSignal;
  readonly deadline: AbortSignal;
} {
  const deadline = AbortSignal.timeout(timeoutMs);
  return {
    combined: caller ? AbortSignal.any([caller, deadline]) : deadline,
    deadline,
  };
}

/**
 * Fetches one bounded page from `POST /bioportal/integrated-search`.
 * Returns `null` if cancelled by the caller's signal; never throws.
 */
export async function fetchIntegratedSearchSample(
  baseUrl: string,
  valueConstraints: SerializedValueConstraints,
  options: SampleFetchOptions,
): Promise<PreviewSampleState | null> {
  const limit = options.limit ?? PREVIEW_PAGE_SIZE;
  const offset = Math.max(0, options.offset);
  const trimmedQuery = options.query.trim();
  const filtered = trimmedQuery.length > 0;
  const language = options.language?.trim();
  const url = language
    ? `${baseUrl}bioportal/integrated-search?lang=${encodeURIComponent(language)}`
    : `${baseUrl}bioportal/integrated-search`;
  const body: {
    valueConstraints: SerializedValueConstraints;
    inputText?: string;
    limit: number;
    offset: number;
  } = {
    valueConstraints,
    ...(filtered ? { inputText: trimmedQuery } : {}),
    limit,
    offset,
  };
  const { combined, deadline } = combineSignals(options.signal, options.timeoutMs ?? PREVIEW_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: combined,
    });
    if (options.signal?.aborted) return null;
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (options.signal?.aborted) return null;
    return parseIntegratedSearchResponse(response.status, payload, offset, limit, PREVIEW_MAX_RESULTS, filtered);
  } catch {
    if (options.signal?.aborted) return null;
    return {
      ...emptySampleState(limit, 'unavailable'),
      offset,
      filtered,
      reasonCode: deadline.aborted ? 'timeout' : 'network',
    };
  }
}

/**
 * Verifies one exact IRI against `POST /bioportal/validate-term` with bounded timeout and
 * cancellation. Returns `null` if cancelled by the caller's signal; never throws.
 */
export async function verifyPreviewTerm(
  baseUrl: string,
  valueConstraints: SerializedValueConstraints,
  iri: string,
  options: VerifyPreviewOptions = {},
): Promise<MembershipVerdict | null> {
  const { combined } = combineSignals(options.signal, options.timeoutMs ?? PREVIEW_TIMEOUT_MS);
  const answer = await verifySemantic(
    `${baseUrl}bioportal/validate-term`,
    { termIri: iri, valueConstraints },
    iri,
    combined,
  );
  if (options.signal?.aborted) return null;
  return classifyMembershipVerdict(iri, answer, valueConstraints);
}
