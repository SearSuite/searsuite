import { LocalActionCommand, type SheetCommandBus } from '@searsuite/sear-assembly-commands';
import { Plugin, PluginKey, type PluginExtension } from '@searsuite/sear-assembly-plugin';
import { isMatrixStructureOperation, isUpdateCellOperation } from '@searsuite/sear-domain-ot';
import type { Transaction } from '@searsuite/sear-domain-transaction';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import {
  SheetClipboardCodecSymbol,
  SheetClipboardDataSourceSymbol,
  type SheetClipboardCodec,
  type SheetClipboardDataSource,
} from '../../SheetClipboardContracts';
import { CancelCutRangeCommand, CopyRangeCommand, CutRangeCommand, PasteRangeCommand } from '../../SheetClipboardCommands';
import { CopyRangeSheetCommand } from '../../CopyRangeSheetCommand';
import { CutRangeSheetCommand } from '../../CutRangeSheetCommand';
import { PasteRangeSheetCommand } from '../../PasteRangeSheetCommand';
import { SheetPasteMode } from '../../SheetPasteMode';

const pluginKey = new PluginKey('SheetClipboard');

/** Default sheet clipboard plugin. System clipboard I/O remains a host-owned SheetClipboardPort. */
@Injectable()
export class SheetClipboardPlugin extends Plugin<Record<string, never>> implements PluginExtension<SheetCommandBus> {
  readonly #source: SheetClipboardDataSource;
  readonly #codec: SheetClipboardCodec;

  public static readonly symbol = Symbol.for('SheetClipboardPlugin');
  public static readonly pluginKey = pluginKey;

  public constructor(
    @Inject(SheetClipboardDataSourceSymbol)
    source: SheetClipboardDataSource,
    @Inject(SheetClipboardCodecSymbol)
    codec: SheetClipboardCodec,
    private readonly fixedPasteMode?: SheetPasteMode,
  ) {
    super({ key: pluginKey, state: {} });
    this.#source = source;
    this.#codec = codec;
  }

  /** Registers the semantic clipboard commands on this editor's bus. */
  public registerCommands(commands: SheetCommandBus): void {
    commands.register(CopyRangeCommand, (input) => new CopyRangeSheetCommand(this.#source, this.#codec, input));
    commands.register(CutRangeCommand, (input) => new CutRangeSheetCommand(this.#source, this.#codec, input));
    commands.register(
      CancelCutRangeCommand,
      (input) => new LocalActionCommand(CancelCutRangeCommand.id, () => {
        const session = this.#source.cutSession;
        if (session && (!input || session.getPending()?.id === input.cutId)) session.cancel();
      }),
    );
    commands.register(PasteRangeCommand, (input) => new PasteRangeSheetCommand(this.#source, this.#codec, {
      ...input,
      mode: this.fixedPasteMode ?? input.mode ?? SheetPasteMode.All,
    }));
  }

  public override onTransactionCommitted(transaction: Transaction): void {
    const session = this.#source.cutSession;
    if (!session || transaction.pluginKey !== this.#source.target) return;
    const pending = session.getPending();
    if (!pending || pending.sourceId !== this.#source.cutSourceId) return;
    const { start, end } = pending.range;
    const invalidated = transaction.operations.some(operation =>
      isMatrixStructureOperation(operation) ||
      (isUpdateCellOperation(operation) &&
        operation.p[0] >= start[0] && operation.p[0] <= end[0] &&
        operation.p[1] >= start[1] && operation.p[1] <= end[1]),
    );
    if (invalidated) session.cancel();
  }

  public registerState() {
    return { key: this.key, state: this.getState(), dataEngine: { enabled: false } };
  }

  public apply(state: Record<string, never>, _transaction: Transaction): Record<string, never> {
    return state;
  }
}
