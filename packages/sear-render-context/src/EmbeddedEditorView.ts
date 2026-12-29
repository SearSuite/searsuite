import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type RenderContext } from './RenderContext';

/** Logical editor viewport and the density of its raster target. */
export interface RenderViewportSize {
  readonly width: number;
  readonly height: number;
  readonly rasterScale: number;
}

/** Stable reference to a separately owned editor document. */
export interface EmbeddedEditorReference {
  readonly type: string;
  readonly resourceId: string;
}

/** Presentation of an editor in a host-owned rectangle. */
export interface EmbeddedEditorView {
  /** Returns the child surface for the requested placement and effective raster density. */
  prepare(rasterScale: number, rect: PositionRectProps): ReturnType<RenderContext['getRenderTarget']>;
  destroy(): void;
}

export interface EmbeddedEditorViewRequest {
  readonly reference: EmbeddedEditorReference;
  readonly context: RenderContext;
  readonly viewport: Pick<PositionRectProps, 'width' | 'height'>;
  readonly ancestry: readonly EmbeddedEditorReference[];
}

export interface EmbeddedEditorViewFactory {
  readonly type: string;
  mount(request: EmbeddedEditorViewRequest): EmbeddedEditorView;
}

/** Local ancestry supplied to a child host through its isolated container. */
export const EmbeddedEditorAncestrySymbol = Symbol.for('EmbeddedEditorAncestry');
