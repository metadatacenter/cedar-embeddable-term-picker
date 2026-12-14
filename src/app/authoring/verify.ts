import { ValidationPolicy } from 'cedar-model-typescript-library/policy';
export interface SemanticAnswer {
  iri: string;
  status: 'passed' | 'failed' | 'notChecked' | 'unavailable';
  code: string;
  message: string;
}

/** Transport does not turn an unavailable authority into a non-existent identifier. */
export async function verifySemantic(
  url: string,
  body: unknown,
  iri: string,
  signal?: AbortSignal,
): Promise<SemanticAnswer> {
  const deadline = AbortSignal.timeout(30000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    if (!response.ok) throw new Error();
    const value: SemanticAnswer = await response.json();
    if (
      !value ||
      !ValidationPolicy.acceptsSemanticResult(
        !!body && typeof body === 'object' && Object.hasOwn(body, 'valueConstraints'),
        value.status,
        value.code,
      ) ||
      typeof value.message !== 'string' ||
      value.iri !== iri
    )
      throw new Error();
    return value;
  } catch {
    return { iri, status: 'unavailable', code: 'semanticUnavailable', message: '' };
  }
}
