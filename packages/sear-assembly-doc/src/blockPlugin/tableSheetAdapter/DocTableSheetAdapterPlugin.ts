import { defineDocCommand, type DocCommandBus, type DocCommandResult } from '@searsuite/sear-assembly-commands';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import { type ReadonlyDocNodeSchema } from '@searsuite/sear-domain-doc';
import { type SheetMatrix } from '@searsuite/sear-domain-sheet';
import { Injectable } from '@searsuite/sear-foundation-di';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import { DocPlugin } from '../../plugin/DocPluginContracts';
import { convertDocTableToSheet } from './convertDocTableToSheet';

/** Input accepted by ConvertDocTableToSheetCommand. */
export interface ConvertDocTableToSheetInput {
  /** Complete table tree, including header rows and cells with spans. */
  readonly table: ReadonlyDocNodeSchema;
}

/** Detached Sheet data projected from one Doc table. */
export interface ConvertDocTableToSheetResult extends DocCommandResult {
  /** Rich-text cell values at their logical Sheet coordinates. */
  readonly sheetMatrix: SheetMatrix;
  /** Merge extents stored at each merged range's top-left anchor. */
  readonly cellMergeMatrix: CellMergeMatrix;
}

/** Projects a complete Doc table to Sheet data without changing editor state. */
export const ConvertDocTableToSheetCommand = defineDocCommand<
  ConvertDocTableToSheetInput,
  ConvertDocTableToSheetResult
>('doc.convertTableToSheet');

/** Optional Doc plugin that registers the Sheet data projection command. */
@Injectable()
export class DocTableSheetAdapterPlugin extends DocPlugin<null> {
  public readonly repaint = false;
  public readonly reflow = false;
  /** DI token for resolving the adapter plugin. */
  public static readonly symbol = Symbol.for('DocTableSheetAdapterPlugin');

  /** Creates a stateless projection plugin. */
  public constructor() {
    super({ key: new PluginKey('DocTableSheetAdapter'), state: null });
  }

  public registerState() {
    return { key: this.key, state: null };
  }

  public apply(): null {
    return null;
  }

  public registerCommands(commands: DocCommandBus): void {
    const { id } = ConvertDocTableToSheetCommand;
    commands.register(ConvertDocTableToSheetCommand, ({ table }) => ({
      id,
      execute: () => ({ pipeline: new Pipeline(id), ...convertDocTableToSheet(table) }),
    }));
  }
}
