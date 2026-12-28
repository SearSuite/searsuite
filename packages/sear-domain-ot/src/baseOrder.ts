import { SearError } from '@searsuite/sear-foundation-error';

/** Place a single stable ID before its anchor, or remove it on deletion. */
export function baseOrder(prev: string[], itemId: string, change: { action: string; before?: string }): string[] {
  const value = prev.filter((id) => id !== itemId);
  if (change.action !== 'delete') {
    const index = change.before === undefined ? value.length : value.indexOf(change.before);
    if (index < 0) throw new SearError('Unknown Base order anchor.');
    value.splice(index, 0, itemId);
  }
  return value;
}
