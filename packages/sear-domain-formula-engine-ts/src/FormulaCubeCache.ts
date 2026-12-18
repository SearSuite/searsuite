import type { FormulaCubeQuery, FormulaCubeResult, FormulaCubeService } from '@searsuite/sear-domain-formula-engine';
import { AsyncFormulaServiceCache } from './AsyncFormulaServiceCache';

/** Host-driven OLAP cache backed by the shared asynchronous service cache. */
export class FormulaCubeCache extends AsyncFormulaServiceCache<FormulaCubeQuery, FormulaCubeResult> implements FormulaCubeService {
  public constructor(loader: (query: FormulaCubeQuery) => Promise<FormulaCubeResult>, warn: (message: string, error: unknown) => void = () => void 0) {
    super(loader, warn, {
      keyOf: queryKey,
      destroyedMessage: 'Formula cube cache has been destroyed.',
      invalidationMessage: 'Formula cube cache invalidation listener failed.',
      loadFailureMessage: 'Formula cube query failed.',
    });
  }
}

function queryKey(query: FormulaCubeQuery): string {
  return JSON.stringify(sortObject(query));
}

function sortObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObject);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Readonly<Record<string, unknown>>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortObject(entry)]),
  );
}
