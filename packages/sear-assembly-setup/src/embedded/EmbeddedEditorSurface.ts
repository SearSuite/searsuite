import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import {
  type EmbeddedEditorView,
  type EmbeddedEditorViewRequest,
  type RenderContext,
  type RenderViewportSize,
} from '@searsuite/sear-render-context';

interface MountedEditor {
  resize(viewport: RenderViewportSize): void;
  destroy(): void;
}

/** Composes existing editor render targets into an arbitrary parent presentation. */
export function mountEmbeddedEditorSurface(
  request: EmbeddedEditorViewRequest,
  mount: (context: RenderContext, viewport: RenderViewportSize) => MountedEditor,
): EmbeddedEditorView {
  const surface = request.context.cloneNode();
  surface.setViewScale(1);
  let viewport = resolveViewport(request.context, request.viewport);
  const editor = mount(surface, viewport);
  let destroyed = false;
  return {
    render(context, rect) {
      if (destroyed || rect.width <= 0 || rect.height <= 0) return;
      const next = resolveViewport(context, rect);
      if (
        next.width !== viewport.width ||
        next.height !== viewport.height ||
        next.rasterScale !== viewport.rasterScale
      ) {
        editor.resize(next);
        viewport = next;
      }
      context.save();
      try {
        context.beginPath();
        context.rect(rect.x, rect.y, rect.width, rect.height);
        context.clip();
        context.drawImage(surface.getRenderTarget(), rect.x, rect.y, rect.width, rect.height);
      } finally {
        context.restore();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      editor.destroy();
    },
  };
}

function resolveViewport(
  context: RenderContext,
  rect: Pick<PositionRectProps, 'width' | 'height'>,
): RenderViewportSize {
  return { width: rect.width, height: rect.height, rasterScale: context.getRasterScale() * context.getViewScale() };
}
