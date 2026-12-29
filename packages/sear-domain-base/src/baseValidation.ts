import { SearError } from '@searsuite/sear-foundation-error';
/** Accepts nonempty keys that do not shadow properties of Object.prototype. */
export function isBaseId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && !Object.hasOwn(Object.prototype, id);
}

export function requireValid(valid: boolean): void {
  if (!valid) throw new SearError('Invalid Base snapshot or reference.');
}

export function checkOrder(order: string[], items: Record<string, unknown>): void {
  requireValid(
    Array.isArray(order) &&
      new Set(order).size === order.length &&
      order.length === Object.keys(items).length &&
      order.every((id) => isBaseId(id) && Object.hasOwn(items, id)),
  );
}

/** Validate the storage envelope independently of the host-selected formula parser. */
export function isBaseFormula(source: unknown): source is string {
  return typeof source === 'string' && source.startsWith('=') && source.slice(1).trim().length > 0;
}
