import { CSRMatrix } from '@searsuite/sear-domain-matrix';
import { SearError } from '@searsuite/sear-foundation-error';
import { Rect } from '@searsuite/sear-foundation-rect';

/** Deeply copies a committed owner state before applying prospective transactions. */
export function clonePluginStateForStaging<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;

  if (value instanceof CSRMatrix) return CSRMatrix.prototype.cloneForStaging.call(value) as T;
  if (Object.getPrototypeOf(value) === Rect.prototype) return Rect.prototype.clone.call(value) as T;

  const cloneable = value as { clone?: () => unknown };
  if (typeof cloneable.clone === 'function') {
    const copy = cloneable.clone();
    if (copy === value) throw new SearError('Staged state clone must return an independent value.');
    return copy as T;
  }

  if (Array.isArray(value)) return value.map((item) => clonePluginStateForStaging(item)) as T;

  if (value instanceof Map) {
    const cloned = new Map<unknown, unknown>();
    for (const [mapKey, mapValue] of value)
      cloned.set(clonePluginStateForStaging(mapKey), clonePluginStateForStaging(mapValue));
    return cloned as T;
  }

  if (value instanceof Set) {
    const cloned = new Set<unknown>();
    for (const setValue of value) cloned.add(clonePluginStateForStaging(setValue));
    return cloned as T;
  }

  const prototype = Object.getPrototypeOf(value) as object | null;
  const clonedObject = Object.create(prototype) as Record<PropertyKey, unknown>;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor) continue;
    if ('value' in descriptor) {
      descriptor.value = clonePluginStateForStaging(descriptor.value);
      descriptor.writable = true;
      descriptor.configurable = true;
    }
    Object.defineProperty(clonedObject, key, descriptor);
  }
  return clonedObject as T;
}
