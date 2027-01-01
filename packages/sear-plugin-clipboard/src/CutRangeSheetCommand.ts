import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { type SheetCommand, type SheetCommandContext } from '@searsuite/sear-assembly-commands';
import type { SheetClipboardCodec, SheetClipboardDataSource } from './SheetClipboardContracts';
import { CutRangeCommand, type SheetClipboardCommandResult, type SheetCopyRangeInput } from './SheetClipboardCommands';
import { resolveRange } from './SheetClipboardCommandHelpers';
import { SheetClipboardError, SheetClipboardErrorCode } from './SheetClipboardErrors';
import { assertSheetCutAllowed } from './planSheetCutClearTransactions';

export class CutRangeSheetCommand implements SheetCommand<SheetClipboardCommandResult> {
  readonly #source: SheetClipboardDataSource;
  readonly #codec: SheetClipboardCodec;
  readonly #input: SheetCopyRangeInput | void;

  public readonly id = CutRangeCommand.id;

  public constructor(source: SheetClipboardDataSource, codec: SheetClipboardCodec, input: SheetCopyRangeInput | void) {
    this.#source = source;
    this.#codec = codec;
    this.#input = input;
  }

  public execute(_context: SheetCommandContext): SheetClipboardCommandResult {
    const range = resolveRange(this.#input?.range, this.#source);
    if (this.#source.isRowVisible) {
      for (let row = range.start[0]; row <= range.end[0]; row++) {
        if (!this.#source.isRowVisible(row)) {
          throw new SheetClipboardError(SheetClipboardErrorCode.InputRejected,
            'The cut range includes hidden or filtered rows. Copy visible cells or show all rows first.');
        }
      }
    }
    const cutId = this.#source.createClipboardCutId?.();
    const prepareCut = cutId ? this.#source.prepareCrossSheetCut : undefined;
    if (!prepareCut) assertSheetCutAllowed(range, this.#source);
    const encoded = this.#codec.encode(range, this.#source);
    const payload = encoded.structured
      ? { ...encoded, structured: { ...encoded.structured, isCut: true as const, ...(cutId ? { cutId } : {}) } }
      : encoded;
    if (cutId && prepareCut) prepareCut.call(this.#source, cutId, range);
    if (cutId && this.#source.cutSourceId)
      this.#source.cutSession?.begin({
        id: cutId,
        sourceId: this.#source.cutSourceId,
        range,
      });
    return {
      pipeline: new Pipeline(this.id),
      range,
      payload,
    };
  }
}
