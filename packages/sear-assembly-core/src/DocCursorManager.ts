import { type RichTextCaretInfo, type RichTextSelectionRect } from '@searsuite/sear-render-node';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

/**
 * Injectable singleton that bridges document input state and render-node drawing.
 *
 * - The plugin computes pixel cursor coordinates (via DocLayoutEngine) and
 *   calls `setCursor()` before triggering a rerender.
 * - Document overlay render nodes read `getCursor()` and draw the cursor bar if set.
 * - clearCursor() is called on edit-session end so stale state is never drawn.
 */
@Injectable()
export class DocCursorManager {
  /** DI token for resolving DocCursorManager. */
  public static readonly symbol: symbol = Symbol.for('DocCursorManager');

  #info: RichTextCaretInfo | null = null;
  #selectionRects: RichTextSelectionRect[] = [];
  #isCommandExecuting: (() => boolean) | null = null;
  #teardownToken: object | null = null;

  /** Seals assembled cursor writes while preserving command-owned rendering. */
  public enforceCommandBoundary(isCommandExecuting: () => boolean, teardownToken: object): void {
    if (this.#isCommandExecuting) throw new SearError('Doc cursor command boundary is already installed.');
    this.#info = this.#info ? Object.freeze({ ...this.#info }) : null;
    this.#selectionRects = Object.freeze(
      this.#selectionRects.map((rect) => Object.freeze({ ...rect })),
    ) as RichTextSelectionRect[];
    this.#isCommandExecuting = isCommandExecuting;
    this.#teardownToken = teardownToken;
    Object.freeze(this);
  }

  #assertWritable(teardownToken?: object): void {
    if (this.#isCommandExecuting && teardownToken !== this.#teardownToken && !this.#isCommandExecuting()) {
      throw new SearError('Doc cursor changes must run through editor.commands.run(...).');
    }
  }

  /** Set (or update) the cursor render info for the upcoming draw call. */
  public setCursor(info: RichTextCaretInfo): void {
    this.#assertWritable();
    this.#info = this.#isCommandExecuting ? Object.freeze({ ...info }) : info;
  }

  /** Read the cursor render info. Returns null when no edit session is active. */
  public getCursor(): RichTextCaretInfo | null {
    return this.#info;
  }

  /** Set selection highlight rectangles for the upcoming draw call. */
  public setSelectionRects(rects: RichTextSelectionRect[]): void {
    this.#assertWritable();
    this.#selectionRects = this.#isCommandExecuting
      ? (Object.freeze(rects.map((rect) => Object.freeze({ ...rect }))) as RichTextSelectionRect[])
      : rects;
  }

  /** Read the selection highlight rectangles. */
  public getSelectionRects(): RichTextSelectionRect[] {
    return this.#selectionRects;
  }

  /** Clear cursor and selection state (call on edit-session end). */
  public clearCursor(teardownToken?: object): void {
    this.#assertWritable(teardownToken);
    this.#info = null;
    this.#selectionRects = this.#isCommandExecuting
      ? (Object.freeze([] as RichTextSelectionRect[]) as unknown as RichTextSelectionRect[])
      : [];
  }
}
