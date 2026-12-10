import { createUpdateCellOTOperation, type UpdateCellOTOperation } from '@searsuite/sear-domain-ot';
import { SearError } from '@searsuite/sear-foundation-error';

/** Plan ordered range edits against pending values and retain the original value for undo. */
export function planSheetRangeCellUpdates<Entry, Value>(
  entries: readonly Entry[],
  read: (row: number, column: number) => Value | null,
  plan: (entry: Entry, readPending: typeof read) => UpdateCellOTOperation<Value>[],
): UpdateCellOTOperation<Value>[] {
  if (!Array.isArray(entries) || entries.length === 0) throw new SearError('Provide at least one range edit.');
  if (entries.length === 1) return plan(entries[0], read);
  const updates = new Map<string, UpdateCellOTOperation<Value>>();
  function readPending(row: number, column: number): Value | null {
    const update = updates.get(`${row}:${column}`);
    return update ? update.uc.value : read(row, column);
  }
  for (const entry of entries) {
    for (const update of plan(entry, readPending)) {
      const [row, column] = update.p;
      const key = `${row}:${column}`;
      const previous = updates.get(key);
      updates.set(
        key,
        previous ? createUpdateCellOTOperation([row, column], update.uc.value, previous.uc.prev) : update,
      );
    }
  }
  return [...updates.values()];
}
