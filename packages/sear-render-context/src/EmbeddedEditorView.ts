import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { SearError } from '@searsuite/sear-foundation-error';
import { type RenderContext } from './RenderContext';

/** Logical editor viewport and the density of its raster target. */
export interface RenderViewportSize {
  /** Logical width available to the editor. */
  readonly width: number;
  /** Logical height available to the editor. */
  readonly height: number;
  /** Raster pixels per logical view unit. */
  readonly rasterScale: number;
}

/** Validate a host size once and detach the logical viewport from its mutable input. */
export function snapshotRenderViewport(size: RenderViewportSize, family: string): RenderViewportSize {
  const { width, height, rasterScale } = size ?? {};
  if (![width, height, rasterScale].every((value) => Number.isFinite(value) && value > 0))
    throw new SearError(`Invalid ${family} viewport.`, { width, height, rasterScale });
  return Object.freeze({ width, height, rasterScale });
}

/** Stable reference to a separately owned editor document. */
export interface EmbeddedEditorReference {
  /** Editor type used to select the child view factory. */
  readonly type: string;
  /** Stable identity of the resource within its editor type. */
  readonly resourceId: string;
}

/** Presentation of an editor in a host-owned rectangle. */
export interface EmbeddedEditorView {
  /** Returns the child surface for the requested placement and effective raster density. */
  prepare(rasterScale: number, rect: PositionRectProps): ReturnType<RenderContext['getRenderTarget']>;
  /** Release the child presentation and its resources. */
  destroy(): void;
}

/** Inputs supplied by the parent when mounting a referenced editor. */
export interface EmbeddedEditorViewRequest {
  /** Resource whose presentation the host is requesting. */
  readonly reference: EmbeddedEditorReference;
  /** Host rendering context used to prepare the child surface. */
  readonly context: RenderContext;
  /** Initial logical size allocated to the embedded presentation. */
  readonly viewport: Pick<PositionRectProps, 'width' | 'height'>;
  /** Chain of parent resources used to detect cyclic embeddings. */
  readonly ancestry: readonly EmbeddedEditorReference[];
}

/** Mounts an editor type as an independent presentation inside a parent view. */
export interface EmbeddedEditorViewFactory {
  /** Editor type handled by this factory. */
  readonly type: string;
  /** Create the child view for the supplied host placement and resource chain. */
  mount(request: EmbeddedEditorViewRequest): EmbeddedEditorView;
}

/** Local ancestry supplied to a child host through its isolated container. */
export const EmbeddedEditorAncestrySymbol = Symbol.for('EmbeddedEditorAncestry');
