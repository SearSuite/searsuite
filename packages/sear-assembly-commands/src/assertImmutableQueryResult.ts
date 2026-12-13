import { SearError } from '@searsuite/sear-foundation-error';

const verified = new WeakSet<object>();

/** Concatenates frozen dense chunks, validating shared chunks only once across query snapshots. */
export function concatImmutableQueryArrays<T>(chunks: Iterable<readonly T[]>): readonly T[] {
  const result: T[] = [];
  for (const chunk of chunks) {
    if (!Array.isArray(chunk)) throw new SearError('Immutable query chunks must be arrays.');
    assertImmutableQueryResult(chunk);
    for (let i = 0; i < chunk.length; i++) {
      // Holes could read unverified inherited values even on a frozen array.
      if (!Object.hasOwn(chunk, i)) throw new SearError('Immutable query chunks must be dense.');
      result.push(chunk[i]);
    }
  }
  Object.freeze(result);
  verified.add(result);
  return result;
}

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
