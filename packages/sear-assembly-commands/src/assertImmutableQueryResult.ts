import { SearError } from '@searsuite/sear-foundation-error';

const verified = new WeakSet<object>();

/** Validates frozen data once per identity; mutable results never cross the query boundary. */
export function assertImmutableQueryResult(value: unknown): void {
  if (typeof value === 'function') throw new SearError('Immutable queries require frozen data without functions.');
  if (value === null || typeof value !== 'object' || verified.has(value)) return;
  if (!Object.isFrozen(value)) throw new SearError('Immutable queries require deeply frozen data.');
  const visiting = new WeakSet<object>();
  const pending: object[] = [];
  function visit(item: unknown): void {
    if (typeof item === 'function') throw new SearError('Immutable queries require frozen data without functions.');
    if (item === null || typeof item !== 'object' || verified.has(item) || visiting.has(item)) return;
    if (!Object.isFrozen(item)) throw new SearError('Immutable queries require deeply frozen data.');
    const prototype = Object.getPrototypeOf(item);
    if (!Array.isArray(item) && prototype !== Object.prototype && prototype !== null)
      throw new SearError(
        'Immutable queries require plain data without executable prototypes or mutable internal slots.',
      );
    visiting.add(item);
    for (const key of Reflect.ownKeys(item)) {
      const property = Object.getOwnPropertyDescriptor(item, key)!;
      if (!('value' in property)) throw new SearError('Immutable queries cannot expose accessors.');
      visit(property.value);
    }
    pending.push(item);
  }
  visit(value);
  for (const item of pending) verified.add(item);
}
