import { DocSelectionPointType, DocTableSelectionMode, type DocCellSelectionPoint } from '@searsuite/sear-domain-doc';
import { CellRegion } from '@searsuite/sear-render-registry';
import { type SheetDocumentInputCommandInput } from '@searsuite/sear-plugin-cell-editor';
import { type SheetCellEditorPointerInput } from '@searsuite/sear-render';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type CoordinatePoint, type EventWithOffset, type RenderContext } from '@searsuite/sear-render-context';
import { drawRenderLayers, type RenderLayer, applyClip, RichTextVisualNode, type ClipRegion } from '@searsuite/sear-render-node';
import { type DocSheetTableCommandAdapter } from './DocSheetTableCommandAdapter';

/** Places the complete Sheet scene in the document at the measured block origin. */
export class DocSheetTableBlockNode extends RichTextVisualNode {
  get #view() {
    return this.adapter.readView();
  }

  public constructor(
    block: DocBlockLayout,
    rect: PositionRectProps,
    public readonly adapter: DocSheetTableCommandAdapter,
  ) {
    super({
      rect,
      nodeKey: block.id,
      blockId: block.id,
      blockIndex: block.index,
      renderRole: 'block',
      semanticRole: 'sheet-table',
      depth: 1,
    });
  }

  public drawScene(context: RenderContext, clip?: ClipRegion): void {
    const rect = clip && !Array.isArray(clip) ? clip : this.positionRect;
    const x = Math.max(0, rect.x - this.x);
    const y = Math.max(0, rect.y - this.y);
    const width = Math.min(this.width, rect.x + rect.width - this.x) - x;
    const height = Math.min(this.height, rect.y + rect.height - this.y) - y;
    if (width <= 0 || height <= 0) return;

    context.save();
    try {
      applyClip(context, clip);
      context.translate(this.x, this.y);
      context.beginPath();
      context.rect(0, 0, this.width, this.height);
      context.clip();
      drawRenderLayers(context, this.adapter.getView().renderContent({ x, y, width, height }));
    } finally {
      context.restore();
    }
  }

  /** Uses the mounted Sheet's visible cell borders without calculating its grid in Doc. */
  public override getSelectionMaskGaps(viewport: PositionRectProps, pixel: number): readonly PositionRectProps[] {
    const x = Math.max(0, viewport.x - this.x);
    const y = Math.max(0, viewport.y - this.y);
    const width = Math.min(this.width, viewport.x + viewport.width - this.x) - x;
    const height = Math.min(this.height, viewport.y + viewport.height - this.y) - y;
    if (width <= 0 || height <= 0) return [];
    return this.adapter.getView().getSelectionMaskGaps({ x, y, width, height }, pixel).map((rect) => ({
      ...rect, x: this.x + rect.x, y: this.y + rect.y,
    }));
  }

  /** Forwards a host event to the registered Sheet view extensions. */
  public dispatchPointer(
    name: string,
    point: CoordinatePoint,
    origin: Omit<EventWithOffset, 'offsetX' | 'offsetY'>,
    mapHostViewToWorld: (view: CoordinatePoint) => CoordinatePoint | undefined,
  ): boolean {
    return this.adapter.getView().dispatchPointer(name, this.toSheetPoint(point), origin, mapHostViewToWorld);
  }

  public toSheetPoint(point: CoordinatePoint): CoordinatePoint {
    return { x: point.x - this.x, y: point.y - this.y };
  }

  public leavePointer(): void {
    this.#view?.leavePointer();
  }

  public scrollHorizontally(delta: number): boolean {
    return this.adapter.getView().scrollHorizontally(delta);
  }

  public startScrollbarDrag(point: CoordinatePoint) {
    const drag = this.adapter.getView().startScrollbarDrag(this.toSheetPoint(point));
    return drag && { move: (next: CoordinatePoint) => drag.move(this.toSheetPoint(next)), end: drag.end };
  }

  public hasViewRendering(): boolean {
    return this.adapter.getView().hasViewRendering;
  }

  /** Maps Sheet grid and header hit geometry to the document selection protocol. */
  public selectionPoint(point: CoordinatePoint): DocCellSelectionPoint | undefined {
    const hit = this.adapter.getView().selectionPoint(this.toSheetPoint(point));
    if (!hit) return undefined;
    const mode = hit.region === CellRegion.RowHeader ? DocTableSelectionMode.Rows :
      hit.region === CellRegion.ColumnHeader ? DocTableSelectionMode.Columns :
      hit.region === CellRegion.Corner ? DocTableSelectionMode.All : DocTableSelectionMode.Cells;
    return { type: DocSelectionPointType.Cell, tablePath: this.adapter.tablePath, row: hit.row, column: hit.column, mode };
  }

  /** Enters the selected cell's lightweight document editor. */
  public openEdit(point?: CoordinatePoint): boolean {
    const cell = this.#view?.selection.readActiveCell();
    if (!this.#view || !cell) return false;
    return this.#view.editing.open(
      cell,
      point
        ? {
            type: 'pointerDown',
            point: { x: point.x - this.x, y: point.y - this.y },
          }
        : undefined,
    );
  }

  public isEditing(): boolean {
    return this.#view?.editing.isEditing() ?? false;
  }

  public containsEditPoint(point: CoordinatePoint): boolean {
    return this.#view?.editing.contains({ x: point.x - this.x, y: point.y - this.y }) ?? false;
  }

  public editInput(input: SheetDocumentInputCommandInput): void {
    if (this.#view?.editing.isEditing() || this.#view?.selection.readActiveCell()) this.#view?.editing.input(input);
  }

  public editPointer(input: SheetCellEditorPointerInput): void {
    this.#view?.editing.pointer({ ...input, point: { x: input.point.x - this.x, y: input.point.y - this.y } });
  }

  /** Forwards the input intent to the table's command adapter. */
  public finishEdit(commit: boolean): boolean {
    if (commit) return this.adapter.commitCellEdit();
    this.adapter.cancelCellEdit();
    return true;
  }

  public getEditCaret(): CoordinatePoint | undefined {
    const point = this.#view?.editing.getCaret();
    return point && { x: point.x + this.x, y: point.y + this.y };
  }

  public readSelectedEditText(): string | null {
    return this.#view?.editing.readSelectedText() ?? null;
  }

  /** Projects interaction in local coordinates, clipping selection and editing to the table. */
  public interactionLayers(active: boolean, visible?: PositionRectProps): RenderLayer[] {
    // A structural edit replaces the projection before the content pass mounts its new Sheet.
    const view = active ? this.adapter.getView() : this.#view;
    if (!view) return [];
    const y = visible ? Math.max(0, visible.y - this.y) : 0;
    const height = visible ? Math.min(this.height, visible.y + visible.height - this.y) - y : 0;
    const layers = view.renderViews(active, height > 0 ? { x: 0, y, width: this.width, height } : undefined);
    if (active && this.isEditing()) layers.push(...view.editing.render());
    else if (view.selection.hasSelection()) {
      const clip = { x: 0, y: 0, width: this.width, height: this.height };
      for (const layer of view.selection.render()) layers.push({ ...layer, clip });
    }
    return layers;
  }
}
