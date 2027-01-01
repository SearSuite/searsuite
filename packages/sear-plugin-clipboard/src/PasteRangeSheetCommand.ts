import { Pipeline, PipelineStepKind } from '@searsuite/sear-assembly-plugin';
import { createSheetTransaction, type SheetCommand, type SheetCommandContext } from '@searsuite/sear-assembly-commands';
import type { CellFormat } from '@searsuite/sear-domain-cell-types';
import type {
  SheetClipboardCodec,
  SheetClipboardDataSource,
  SheetClipboardDecodeContext,
  SheetClipboardDecodedRange,
  SheetClipboardDecodedRow,
} from './SheetClipboardContracts';
import { PasteRangeCommand, type SheetPasteRangeInput, type SheetPasteRangeResult } from './SheetClipboardCommands';
import { assertPasteBounds, resolvePasteTarget, resolveRange } from './SheetClipboardCommandHelpers';
import { assertClipboardMergedRanges, assertPasteMergeTarget } from './SheetClipboardValidation';
import { SheetClipboardError, SheetClipboardErrorCode } from './SheetClipboardErrors';
import { createPasteFormatOperations, createPasteOperations } from './SheetClipboardOperations';
import { SheetPasteMode } from './SheetPasteMode';

export class PasteRangeSheetCommand implements SheetCommand<SheetPasteRangeResult> {
  readonly #source: SheetClipboardDataSource;
  readonly #codec: SheetClipboardCodec;
  readonly #input: SheetPasteRangeInput;

  public readonly id = PasteRangeCommand.id;

  public constructor(source: SheetClipboardDataSource, codec: SheetClipboardCodec, input: SheetPasteRangeInput) {
    this.#source = source;
    this.#codec = codec;
    this.#input = input;
  }

  public execute(_context: SheetCommandContext): SheetPasteRangeResult {
    const pending = this.#source.cutSession?.getPending();
    const cutId = this.#input.payload.structured?.cutId;
    if (
      (this.#input.mode ?? SheetPasteMode.All) === SheetPasteMode.All &&
      cutId && pending?.id === cutId && pending.sourceId !== this.#source.cutSourceId &&
      this.#source.scheduleCrossSheetMove
    ) {
      const { range, completion } = this.#source.scheduleCrossSheetMove(cutId, pending.sourceId, this.#input);
      return { pipeline: new Pipeline(this.id), range, completion, workbookMove: true };
    }
    return this.plan();
  }

  public plan(): SheetPasteRangeResult {
    const target = resolvePasteTarget(this.#input.target, this.#source);
    const mode = this.#input.mode ?? SheetPasteMode.All;
    const pasteFormats = mode === SheetPasteMode.All || mode === SheetPasteMode.Formats;
    const pasteOwnerFormats = pasteFormats || mode === SheetPasteMode.ContentAndOwnerFormats;
    const restrictMoveToData = mode === SheetPasteMode.Content || mode === SheetPasteMode.ContentAndOwnerFormats;
    const expanded = this.#expandToSelection(
      target,
      this.#codec.decode(this.#input.payload, {
        target,
        valuesOnly: mode === SheetPasteMode.Values,
        ...(mode === SheetPasteMode.All && this.#input.payload.structured?.cutId &&
          this.#source.cutSession?.getPending()?.id === this.#input.payload.structured.cutId
          ? { movedRange: this.#source.cutSession.getPending()!.range } : {}),
        readCellFormat: (row, col) => this.#source.readCellFormat(row, col),
      } satisfies SheetClipboardDecodeContext),
    );
    assertPasteBounds(target, expanded.rows, this.#source);
    const decoded = mode === SheetPasteMode.Values && this.#source.applyDestinationTextStyle
      ? { ...expanded, rows: expanded.rows.map((row, r) => row.map((cell, c) =>
          cell ? this.#source.applyDestinationTextStyle!(target[0] + r, target[1] + c, cell) : null,
        )) }
      : expanded;
    if (decoded.merges) assertClipboardMergedRanges(decoded.merges, decoded.rows);
    assertPasteMergeTarget(
      target,
      decoded.rows,
      this.#source,
      mode === SheetPasteMode.All ? decoded.merges : undefined,
    );
    if (mode !== SheetPasteMode.Formats && this.#source.validatePasteCell) {
      decoded.rows.forEach((row, rowOffset) =>
        row.forEach((cell, columnOffset) => {
          const destination: [number, number] = [target[0] + rowOffset, target[1] + columnOffset];
          const result = this.#source.validatePasteCell!(destination[0], destination[1], cell);
          if (result.reject)
            throw new SheetClipboardError(
              SheetClipboardErrorCode.InputRejected,
              result.message ?? 'Pasted value was rejected by cell validation.',
              { destination, ruleId: result.ruleId },
            );
        }),
      );
    }
    if (mode === SheetPasteMode.All && decoded.merges?.length && !this.#source.planPasteMergedRanges) {
      throw new SheetClipboardError(SheetClipboardErrorCode.InvalidPayload, 'This sheet cannot paste merged cells.');
    }
    const pending = this.#source.cutSession?.getPending();
    const cutId = this.#input.payload.structured?.cutId;
    const localCut = cutId && pending?.id === cutId && pending.sourceId === this.#source.cutSourceId;
    if (restrictMoveToData && this.#input.payload.structured?.isCut && (!localCut || !this.#source.planRangeMove)) {
      throw new SheetClipboardError(SheetClipboardErrorCode.InvalidPayload, 'This content move requires its original sheet session.');
    }
    if (
      (mode === SheetPasteMode.All || restrictMoveToData) &&
      localCut &&
      this.#source.planRangeMove
    ) {
      const destination = {
        start: target,
        end: [
          target[0] + decoded.rows.length - 1,
          target[1] + decoded.rows.reduce((width, row) => Math.max(width, row.length), 0) - 1,
        ] as [number, number],
      };
      const pipeline = new Pipeline(this.id);
      const plans = this.#source.planRangeMove(pending.range, destination);
      if (restrictMoveToData && plans.some(({ target: owner, operations }) => owner !== this.#source.target && operations.length)) {
        throw new SheetClipboardError(SheetClipboardErrorCode.InvalidPayload, 'Content moves cannot change merge geometry or other cell metadata.');
      }
      plans.forEach(({ target: owner, operations }, index) => {
        if (operations.length)
          pipeline.addTransaction(`${this.id}.move.${index}`, createSheetTransaction(owner, [...operations]));
      });
      pipeline.addPostCommit(`${this.id}.completeCut`, () => this.#source.cutSession?.cancel());
      return { pipeline, range: destination };
    }
    const pipeline = new Pipeline(this.id);
    if (mode !== SheetPasteMode.Formats) {
      pipeline.addTransaction(
        this.id,
        createSheetTransaction(this.#source.target, createPasteOperations(target, decoded.rows, this.#source)),
      );
    }
    if (pasteFormats && decoded.formats) {
      pipeline.addTransaction(
        `${this.id}.formats`,
        createSheetTransaction(
          this.#source.formatTarget,
          createPasteFormatOperations(target, decoded.formats, this.#source),
        ),
      );
    }
    if (pasteOwnerFormats && this.#source.planOwnerFormats) {
      const source = this.#source;
      for (const { captured, range, step } of sheetClipboardFormatRanges(decoded, target)) {
        source.planOwnerFormats!(captured, range).forEach(({ target: owner, operations }, index) => {
          if (operations.length && (mode === SheetPasteMode.Formats || owner !== source.target))
            pipeline.addTransaction(`${this.id}.${step}.${index}`, createSheetTransaction(owner, [...operations]));
        });
      }
    }
    if (mode === SheetPasteMode.All && decoded.ownerDataInstances && this.#source.planOwnerData) {
      const requests = decoded.ownerDataInstances.map(({ offset, size, captured }) => ({
        captured,
        destination: {
          start: [target[0] + offset[0], target[1] + offset[1]] as [number, number],
          end: [target[0] + offset[0] + size[0] - 1, target[1] + offset[1] + size[1] - 1] as [number, number],
        },
      }));
      this.#source.planOwnerData(requests).forEach(({ target: owner, operations }, index) => {
        if (operations.length)
          pipeline.addTransaction(`${this.id}.ownerData.${index}`, createSheetTransaction(owner, [...operations]));
      });
    }
    if (mode === SheetPasteMode.All && decoded.merges?.length) {
      const mergePlan = this.#source.planPasteMergedRanges!(decoded.merges, target);
      if (mergePlan.operations.length)
        pipeline.addTransaction(
          `${this.id}.merges`,
          createSheetTransaction(mergePlan.target, [...mergePlan.operations]),
        );
    }
    if (mode === SheetPasteMode.Values && pending) {
      pipeline.addPostCommit(`${this.id}.finishValuePaste`, () => {
        if (this.#source.cutSession?.getPending()?.id === pending.id) this.#source.cutSession.cancel();
      });
    }
    return {
      pipeline,
      range: {
        start: target,
        end: [
          target[0] + decoded.rows.length - 1,
          target[1] + decoded.rows.reduce((width, row) => Math.max(width, row.length), 0) - 1,
        ],
      },
    };
  }

  #expandToSelection(target: [number, number], decoded: SheetClipboardDecodedRange): SheetClipboardDecodedRange {
    if (this.#input.payload.structured?.isCut) return decoded;
    if (this.#input.target) return decoded;
    const selection = this.#source.getSelection();
    if (!selection) return decoded;
    const range = resolveRange(selection, this.#source);
    const sourceHeight = decoded.rows.length;
    const sourceWidth = decoded.rows[0]?.length ?? 0;
    const targetHeight = range.end[0] - range.start[0] + 1;
    const targetWidth = range.end[1] - range.start[1] + 1;
    if (
      sourceHeight === 0 ||
      sourceWidth === 0 ||
      decoded.rows.some((row) => row.length !== sourceWidth) ||
      targetHeight < sourceHeight ||
      targetWidth < sourceWidth ||
      targetHeight % sourceHeight !== 0 ||
      targetWidth % sourceWidth !== 0 ||
      (targetHeight === sourceHeight && targetWidth === sourceWidth)
    )
      return decoded;

    const rows: Array<Array<SheetClipboardDecodedRow[number]>> = Array.from({ length: targetHeight }, () =>
      Array.from({ length: targetWidth }, () => null),
    );
    const formats: Array<Array<CellFormat | null>> | undefined = decoded.formats
      ? Array.from({ length: targetHeight }, () => Array.from({ length: targetWidth }, () => null))
      : undefined;
    const splitRows = sourceHeight === 1 && !!this.#source.isRowVisible && rows.some(
      (_, offset) => !this.#source.isRowVisible!(target[0] + offset),
    );
    const ownerFormatsByRow = decoded.ownerFormatsByRow || (splitRows && decoded.ownerFormats)
      ? Array.from(
          { length: targetHeight },
          () => [] as NonNullable<SheetClipboardDecodedRange['ownerFormatsByRow']>[number],
        )
      : undefined;
    const merges = [] as NonNullable<SheetClipboardDecodedRange['merges']>[number][];
    const ownerDataInstances = [] as NonNullable<SheetClipboardDecodedRange['ownerDataInstances']>[number][];
    for (let rowOffset = 0; rowOffset < targetHeight; rowOffset += sourceHeight) {
      if (splitRows && !this.#source.isRowVisible!(target[0] + rowOffset)) {
        rows[rowOffset] = [];
        if (formats) formats[rowOffset] = [];
        continue;
      }
      if (splitRows && decoded.ownerFormats) ownerFormatsByRow![rowOffset] = decoded.ownerFormats;
      for (let columnOffset = 0; columnOffset < targetWidth; columnOffset += sourceWidth) {
        const tile =
          rowOffset === 0 && columnOffset === 0
            ? decoded
            : this.#codec.decode(this.#input.payload, {
                target: [target[0] + rowOffset, target[1] + columnOffset],
                valuesOnly: this.#input.mode === SheetPasteMode.Values,
                readCellFormat: (row, col) => this.#source.readCellFormat(row, col),
              });
        tile.rows.forEach((row, rowIndex) =>
          row.forEach((cell, columnIndex) => {
            rows[rowOffset + rowIndex]![columnOffset + columnIndex] = cell;
          }),
        );
        tile.formats?.forEach((row, rowIndex) =>
          row.forEach((format, columnIndex) => {
            formats![rowOffset + rowIndex]![columnOffset + columnIndex] = format;
          }),
        );
        tile.ownerFormatsByRow?.forEach((captured, rowIndex) => {
          ownerFormatsByRow![rowOffset + rowIndex] = captured;
        });
        tile.merges?.forEach((merge) =>
          merges.push({
            start: [merge.start[0] + rowOffset, merge.start[1] + columnOffset],
            end: [merge.end[0] + rowOffset, merge.end[1] + columnOffset],
          }),
        );
        tile.ownerDataInstances?.forEach((instance) =>
          ownerDataInstances.push({
            ...instance,
            offset: [instance.offset[0] + rowOffset, instance.offset[1] + columnOffset],
          }),
        );
      }
    }
    return {
      rows,
      ...(formats ? { formats } : {}),
      ...(!splitRows && decoded.ownerFormats ? { ownerFormats: decoded.ownerFormats } : {}),
      ...(ownerFormatsByRow ? { ownerFormatsByRow } : {}),
      ...(ownerDataInstances.length ? { ownerDataInstances } : {}),
      ...(decoded.merges ? { merges } : {}),
    };
  }
}

/** Plans the target of a Workbook move with the normal Sheet paste codec and validation. */
export function planSheetClipboardPaste(
  source: SheetClipboardDataSource,
  codec: SheetClipboardCodec,
  input: SheetPasteRangeInput,
) {
  const { range, pipeline } = new PasteRangeSheetCommand(source, codec, input).plan();
  const transactions = pipeline.steps.flatMap((step) =>
    step.kind === PipelineStepKind.Transaction && step.transaction ? [step.transaction] : [],
  );
  return { range, transactions };
}

/** Resolves portable format captures for a rectangle or a compacted visible-row copy. */
export function sheetClipboardFormatRanges(decoded: SheetClipboardDecodedRange, target: [number, number],
  end: [number, number] = [target[0] + decoded.rows.length - 1,
    target[1] + decoded.rows.reduce((width, row) => Math.max(width, row.length), 0) - 1]) {
  const ranges = [];
  if (decoded.ownerFormats) ranges.push({ captured: decoded.ownerFormats, range: { start: target, end }, step: 'ownerFormat' });
  decoded.ownerFormatsByRow?.forEach((captured, offset) => {
    const row = target[0] + offset;
    const column = Math.min(end[1], target[1] + (decoded.rows[offset]?.length ?? 0) - 1);
    if (row > end[0] || column < target[1]) return;
    const range = { start: [row, target[1]] as [number, number], end: [row, column] as [number, number] };
    ranges.push({ captured, range, step: `rowOwnerFormat.${offset}` });
  });
  return ranges;
}
