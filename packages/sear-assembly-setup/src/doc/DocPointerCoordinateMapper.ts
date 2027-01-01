import { DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { SearCoreDoc } from '@searsuite/sear-assembly-core';
import { ReadDocNavigationSnapshotQuery } from '@searsuite/sear-assembly-doc';
import { type DocCursorPos } from '@searsuite/sear-domain-doc';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type PointerInput } from '@searsuite/sear-render-cursor';
import { CoordinateTransformer } from '@searsuite/sear-render-context';

import { type DocInteractionRuntime } from './DocInteractionRuntime';
import { DocViewportEnvironment } from './DocViewportEnvironment';

/** Maps surface pointer coordinates into document cursor positions. */
@Injectable()
export class DocPointerCoordinateMapper implements DocInteractionRuntime {
  readonly #viewportEnvironment: DocViewportEnvironment;
  readonly #searCoreDoc: SearCoreDoc;
  readonly #queries: DocQueryRegistry;
  readonly #coordinates: CoordinateTransformer;

  /** DI token for resolving the document pointer coordinate mapper. */
  public static readonly symbol = Symbol.for('DocPointerCoordinateMapper');

  /** Creates a coordinate mapper for document pointer interaction. */
  public constructor(
    @Inject(DocViewportEnvironment.symbol)
    viewportEnvironment: DocViewportEnvironment,
    @Inject(SearCoreDoc.symbol)
    searCoreDoc: SearCoreDoc,
    @Inject(DocQueryRegistry.symbol)
    queries: DocQueryRegistry,
    @Inject(CoordinateTransformer.symbol)
    coordinates: CoordinateTransformer,
  ) {
    this.#viewportEnvironment = viewportEnvironment;
    this.#searCoreDoc = searCoreDoc;
    this.#queries = queries;
    this.#coordinates = coordinates;
  }

  /** Returns the render root that receives pointer events. */
  public getRoot(): unknown {
    return this.#viewportEnvironment.getRoot();
  }

  /** Returns the current viewport model. */
  public getViewport() {
    return this.#viewportEnvironment.getViewport();
  }

  /** Returns the current editable content rectangle. */
  public getContentRect() {
    return this.#viewportEnvironment.getContentRect();
  }

  /** Resolves render-root offset in host-view coordinates. */
  public readRootViewOffset(): { x: number; y: number } {
    return this.#viewportEnvironment.readRootViewOffset();
  }

  /** Do not expand words when the nearest caret is in a remote line or another block. */
  public hitsText(input: PointerInput): boolean {
    if (!this.#queries.has(ReadDocNavigationSnapshotQuery)) return false;
    const snapshot = this.#queries.run(ReadDocNavigationSnapshotQuery, undefined);
    const world = this.#coordinates.viewToWorld(input.position);
    const rect = this.#viewportEnvironment.getContentRect();
    const x = world.x - rect.x, y = world.y - rect.y;
    return snapshot?.lines.some((line) => line.editable !== false && y >= line.y && y < line.y + line.height &&
      x >= line.x && x <= line.x + line.chars.reduce((width, char) => width + char.width, 0)) ?? false;
  }

  /** Resolves a pointer input to the nearest document cursor. */
  public resolveCursorFromPointer(input: PointerInput): DocCursorPos {
    const snapshot = this.#queries.has(ReadDocNavigationSnapshotQuery)
      ? this.#queries.run(ReadDocNavigationSnapshotQuery, undefined)
      : null;
    if (!snapshot) return { path: [0, 0], offset: 0 };
    const contentRect = this.#viewportEnvironment.getContentRect();
    const world = this.#coordinates.viewToWorld(input.position);
    let px = world.x - contentRect.x;
    const py = world.y - contentRect.y;
    const viewportBlock = snapshot.blocks?.find((block) => block.horizontalViewport &&
      py >= block.rect.y && py < block.rect.y + block.horizontalViewport.contentHeight);
    if (viewportBlock?.horizontalViewport) {
      px = Math.min(Math.max(0, viewportBlock.horizontalViewport.width - 0.01), Math.max(0, px));
    }
    return this.#searCoreDoc.resolveCursorFromPoint(px, py, snapshot);
  }
}
