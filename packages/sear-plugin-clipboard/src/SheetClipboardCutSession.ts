import { isInsideCommandExecution } from '@searsuite/sear-assembly-plugin';
import { SearError } from '@searsuite/sear-foundation-error';
import type { SheetClipboardRangeInput } from './SheetClipboardCommands';

export interface PendingSheetCut {
  readonly id: string;
  readonly sourceId: string;
  readonly range: SheetClipboardRangeInput;
}

/** Transient cut intent shared by the sheets mounted in one workbook. */
export class SheetClipboardCutSession {
  public static readonly symbol = Symbol.for('SheetClipboardCutSession');
  #pending: PendingSheetCut | null = null;

  /** Binds writes to the editor or Workbook that owns this cut session. */
  readonly #isExecuting: () => boolean;

  public constructor(isExecuting: () => boolean = isInsideCommandExecution) {
    this.#isExecuting = isExecuting;
    Object.freeze(this);
  }

  public getPending(): PendingSheetCut | null {
    return this.#pending;
  }

  public begin(pending: PendingSheetCut): void {
    this.#assertCommand();
    this.#pending = Object.freeze({
      id: pending.id,
      sourceId: pending.sourceId,
      range: Object.freeze({
        start: Object.freeze([...pending.range.start] as [number, number]),
        end: Object.freeze([...pending.range.end] as [number, number]),
      }),
    });
  }

  public cancel(): void {
    this.#assertCommand();
    this.#pending = null;
  }

  #assertCommand(): void {
    if (!this.#isExecuting()) throw new SearError('Clipboard cut state must change through a command.');
  }
}
