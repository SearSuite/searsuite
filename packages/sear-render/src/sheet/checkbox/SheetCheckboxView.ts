import { type SheetCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { type CellTypeCatalog } from '@searsuite/sear-domain-cell';
import { CheckboxCellType, ToggleCheckboxesCommand } from '@searsuite/sear-plugin-checkbox';
import { SelectRangeCommand } from '@searsuite/sear-plugin-selection';
import { CursorToken, type CursorPlugin, type PointerPlugin, registerPointerTarget } from '@searsuite/sear-render-cursor';
import { type SheetPointerPosition } from '../grid/SheetGridPointerView';
import { ViewExtensionBase, type EventWithOffsetAndTarget } from '@searsuite/sear-render-event-engine';
import {
  defineCellRenderer,
  type CellProperties,
  type SheetRenderCoordinatorManager,
} from '@searsuite/sear-render-registry';
import { CheckboxCell } from './CheckboxCell';

/** View-only services for checkbox glyphs and pointer activation. */
export interface SheetCheckboxViewOptions {
  readonly commands: SheetCommandBus;
  readonly pointer: PointerPlugin<SheetPointerPosition>;
  readonly cursor: CursorPlugin<SheetPointerPosition>;
  readonly coordinator: SheetRenderCoordinatorManager;
  readonly types: CellTypeCatalog;
  beforeToggle(): boolean;
}

/** Renders checkbox values and translates glyph hits into semantic commands. */
export class SheetCheckboxView extends ViewExtensionBase<unknown, CellProperties> {
  public override readonly depth = -25;
  readonly #options: SheetCheckboxViewOptions;
  readonly #disposers: Array<() => void> = [];

  public constructor(options: SheetCheckboxViewOptions) {
    super(new PluginKey('SheetCheckboxView'));
    this.#options = options;
    try {
      this.#disposers.push(
        registerPointerTarget(options.pointer, options.cursor, {
          key: 'sheet.checkbox',
          priority: 50,
          hit: ({ target }) => target?.semanticOwner === CheckboxCellType ? target : undefined,
          token: CursorToken.Pointer,
        }),
      );
      this.#disposers.push(
        options.coordinator.registerStoredValueValidator(
          CheckboxCellType,
          (cell) => options.types.get(CheckboxCellType)?.isStoredValue(cell) ?? false,
        ),
      );
      this.#disposers.push(defineCellRenderer(CheckboxCellType, CheckboxCell).register(options.coordinator));
    } catch (error) {
      this.destroyView();
      throw error;
    }
  }

  #pressed: readonly [number, number] | null = null;

  public onMouseDown(_context: unknown, event: EventWithOffsetAndTarget<CellProperties>): void {
    this.#pressed = null;
    const properties = event.target?.properties;
    if (properties?.semanticOwner !== CheckboxCellType || (event.origin.button ?? 0) !== 0 ||
        event.origin.shiftKey || event.origin.metaKey || event.origin.ctrlKey) return;
    const { startRowIndex: row, startColIndex: column } = properties;
    if (row !== undefined && column !== undefined) this.#pressed = [row, column];
  }

  public onMouseMove(_context: unknown, event: EventWithOffsetAndTarget<CellProperties>): void {
    const hit = event.target?.properties;
    if (hit?.semanticOwner !== CheckboxCellType || hit.startRowIndex !== this.#pressed?.[0] ||
        hit.startColIndex !== this.#pressed?.[1]) this.#pressed = null;
  }

  public onMouseUp(_context: unknown, event: EventWithOffsetAndTarget<CellProperties>): boolean | void {
    const down = this.#pressed;
    this.#pressed = null;
    const hit = event.target?.properties;
    if (!down || hit?.semanticOwner !== CheckboxCellType || (event.origin.button ?? 0) !== 0 ||
        hit.startRowIndex !== down[0] || hit.startColIndex !== down[1]) return;
    if (!this.#options.beforeToggle()) return false;
    const { commands } = this.#options;
    if (commands.has(SelectRangeCommand))
      commands.run(SelectRangeCommand, { anchor: [...down], focus: [...down] });
    commands.run(ToggleCheckboxesCommand, { anchor: [...down], focus: [...down] });
    return false;
  }

  public onDblClick(_context: unknown, event: EventWithOffsetAndTarget<CellProperties>): boolean | void {
    if (event.target?.properties.semanticOwner === CheckboxCellType) return false;
  }

  public destroyView(): void {
    for (const dispose of this.#disposers.splice(0).reverse()) dispose();
  }
}
