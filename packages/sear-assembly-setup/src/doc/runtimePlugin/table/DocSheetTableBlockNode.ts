import { type SheetDocumentInputCommandInput } from '@searsuite/sear-plugin-cell-editor';
import { type SheetCellEditorPointerInput } from '@searsuite/sear-render';
import { type DocBlockLayout } from '@searsuite/sear-domain-editor';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type CoordinatePoint, type RenderContext } from '@searsuite/sear-render-context';
import { applyClip, RichTextVisualNode, type ClipRegion } from '@searsuite/sear-render-node';
import { type DocEmbeddedSearCoreEditor } from '../../../sheet/embedded/createDocEmbeddedSearCoreEditor';

type MountedSheet = ReturnType<DocEmbeddedSearCoreEditor['mount']>;

/** Places the complete Sheet scene in the document at the measured block origin. */
export class DocSheetTableBlockNode extends RichTextVisualNode {
  #view: MountedSheet | undefined;

  public constructor(block: DocBlockLayout, rect: PositionRectProps, private readonly mount: () => MountedSheet) {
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
      this.#view ??= this.mount();
      this.#view.paint(context, { x, y, width, height });
    } finally {
      context.restore();
    }
  }

  /** Starts selection at a document-world point inside this table. */
  public startSelection(point: CoordinatePoint): boolean {
    this.#view ??= this.mount();
    return this.#view.selection.start({ x: point.x - this.x, y: point.y - this.y });
  }

  /** Extends selection from the pointer-down cell even when the pointer leaves the table. */
  public extendSelection(point: CoordinatePoint): boolean {
    return this.#view?.selection.extend({ x: point.x - this.x, y: point.y - this.y }) ?? false;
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

  public finishEdit(commit: boolean): PositionRectProps | undefined {
    const rect = this.#view?.finishEdit(commit);
    return rect && { ...rect, x: rect.x + this.x, y: rect.y + this.y };
  }

  public getEditCaret(): CoordinatePoint | undefined {
    const point = this.#view?.editing.getCaret();
    return point && { x: point.x + this.x, y: point.y + this.y };
  }

  public readSelectedEditText(): string | null {
    return this.#view?.editing.readSelectedText() ?? null;
  }

  /** Paints transient Sheet interaction in the table's own coordinate space. */
  public paintInteraction(context: RenderContext): void {
    context.save();
    try {
      context.beginPath();
      context.rect(0, 0, this.width, this.height);
      context.clip();
      if (this.isEditing()) this.#view?.editing.paint(context);
      else this.#view?.selection.paint(context);
    } finally {
      context.restore();
    }
  }

  protected override onDisposed(): void {
    this.#view?.dispose();
    this.#view = undefined;
  }
}
