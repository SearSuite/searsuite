import {
  defineSheetCommand,
  defineSheetQuery,
  LocalActionCommand,
  type SheetCommandBus,
  SheetQueryRegistry,
  type SheetRangeBounds,
} from '@searsuite/sear-assembly-commands';
import { type SheetPresentationContext } from '@searsuite/sear-assembly-core';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { type Container, Inject, Injectable } from '@searsuite/sear-foundation-di';
import { GetSelections } from '@searsuite/sear-plugin-selection';
import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import { type CellProperties, SheetCellVisualReaderRegistry } from '@searsuite/sear-render-registry';

/** Sets the in-memory selection highlighting preference. */
export const SetSheetFocusHighlightCommand = defineSheetCommand<boolean>('view.setFocusHighlight');

/** Reads the highlighting preference used by the mounted sheet. */
export const ReadSheetFocusHighlightQuery = defineSheetQuery<void, boolean>('view.readFocusHighlight');

const preferenceSymbol = Symbol.for('SheetFocusCellPreference');

/** Optional view that highlights the rows and columns surrounding each selected range. */
@Injectable()
export class SheetFocusCellView extends ViewExtensionBase<SheetPresentationContext, CellProperties> {
  /** Token for registering this view in a Sheet or Workbook. */
  public static readonly symbol = Symbol.for('SheetFocusCellView');
  readonly #queries: SheetQueryRegistry;
  readonly #visuals: SheetCellVisualReaderRegistry;
  /** A workbook may bind one shared preference across its sheet views. */
  public static readonly preferenceSymbol = preferenceSymbol;
  readonly #preference: { enabled: boolean };
  #core?: SheetPresentationContext;
  #ranges: readonly SheetRangeBounds[] = [];

  /** Supplies a sheet-local preference when the host has not provided one. */
  public static registerServices({ container }: { container: Container }): void {
    if (!container.hasBinding(this.preferenceSymbol))
      container.registerInstance(this.preferenceSymbol, { enabled: false });
  }

  #dispose?: () => void;

  /** Binds the current editor's selection queries and cell renderers. */
  constructor(
    @Inject(SheetQueryRegistry.symbol) queries: SheetQueryRegistry,
    @Inject(SheetCellVisualReaderRegistry.symbol) visuals: SheetCellVisualReaderRegistry,
    @Inject(preferenceSymbol) preference: { enabled: boolean },
  ) {
    super(new PluginKey('SheetFocusCell'));
    this.#queries = queries;
    this.#visuals = visuals;
    this.#preference = preference;
  }

  /** Registers the local toggle without creating a document transaction. */
  public registerCommands(commands: SheetCommandBus): void {
    commands.register(
      SetSheetFocusHighlightCommand,
      (enabled) =>
        new LocalActionCommand(SetSheetFocusHighlightCommand.id, () => {
          if (this.#preference.enabled === enabled) return;
          this.#preference.enabled = enabled;
          this.onCommit();
          this.#core?.refreshViewport();
        }),
    );
  }

  /** Exposes the toggle state to status-bar controls. */
  public registerQueries(queries: SheetQueryRegistry): void {
    queries.register(ReadSheetFocusHighlightQuery, () => this.#preference.enabled);
  }

  /** Adds the focus color to the grid's existing visible-cell paint pass. */
  public initializeView(core: SheetPresentationContext): void {
    this.#core = core;
    this.onCommit();
    this.#dispose = this.#visuals.registerOverride({
      id: 'sheet.focusCell',
      properties: ['fill'],
      priority: 0,
      read: ({ rowIndex, columnIndex }) => {
        let highlighted = false;
        for (const { start, end } of this.#ranges) {
          const inRows = rowIndex >= start[0] && rowIndex <= end[0];
          const inColumns = columnIndex >= start[1] && columnIndex <= end[1];
          if (inRows && inColumns) return {};
          if (inRows || inColumns) highlighted = true;
        }
        return highlighted ? { fill: '#F1F3F5' } : {};
      },
    });
  }

  /** The focus color is baked into grid cells when cross-highlighting is enabled. */
  public get invalidatesRetainedViews(): boolean {
    return this.#preference.enabled;
  }

  /** Reads the selected ranges once before the grid rebuilds its visible cells. */
  public onCommit(): void {
    this.#ranges = this.#preference.enabled ? this.#queries.run(GetSelections, undefined) : [];
  }

  /** Releases the editor-local paint override. */
  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#dispose?.();
  }
}
