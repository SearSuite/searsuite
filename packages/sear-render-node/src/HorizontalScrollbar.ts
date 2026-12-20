import { type RenderContext } from '@searsuite/sear-render-context';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Height reserved below content for a horizontal scrollbar. */
export const horizontalScrollbarHeight = 12;

/** Transient appearance of an overlay scrollbar, independent of its content geometry. */
export interface HorizontalScrollbarAppearance {
  readonly opacity: number;
  readonly expanded: boolean;
  readonly dragging: boolean;
}

const scrollHideDelay = 700;
const hoverHideDelay = 250;
const fadeDuration = 160;

/** Shared hover, drag and automatic-fade behavior for any horizontal scrollbar host. */
export class HorizontalScrollbarPresentation {
  #hovered = false;
  #trackHovered = false;
  #dragging = false;
  #opacity = 0;
  #hideTimer: number | undefined;
  #fadeFrame: number | undefined;
  #disposed = false;

  public constructor(private readonly platform: Platform, private readonly invalidate: () => void) {}

  public get appearance(): HorizontalScrollbarAppearance {
    return { opacity: this.#opacity, expanded: this.#trackHovered || this.#dragging, dragging: this.#dragging };
  }

  /** Reveals the thumb on the content surface and expands it over the track. */
  public setHovered(hovered: boolean, trackHovered: boolean): void {
    if (this.#disposed || (hovered === this.#hovered && trackHovered === this.#trackHovered)) return;
    const previous = this.appearance;
    this.#hovered = hovered;
    this.#trackHovered = hovered && trackHovered;
    if (hovered) this.#reveal();
    else if (!this.#dragging) this.#scheduleHide(hoverHideDelay);
    this.#notify(previous);
  }

  /** Shows the scrollbar during scrolling, even without a hovered pointer. */
  public showForScroll(): void {
    if (this.#disposed) return;
    const previous = this.appearance;
    this.#reveal();
    if (!this.#hovered && !this.#dragging) this.#scheduleHide(scrollHideDelay);
    this.#notify(previous);
  }

  /** Keeps the expanded scrollbar visible until the captured gesture ends. */
  public setDragging(dragging: boolean): void {
    if (this.#disposed || this.#dragging === dragging) return;
    const previous = this.appearance;
    this.#dragging = dragging;
    if (dragging) this.#reveal();
    else if (!this.#hovered) this.#scheduleHide(hoverHideDelay);
    this.#notify(previous);
  }

  /** Cancels all pending appearance work when the owning viewport is disposed. */
  public dispose(): void {
    this.#disposed = true;
    this.#cancelPending();
  }

  #reveal(): void {
    this.#cancelPending();
    this.#opacity = 1;
  }

  #scheduleHide(delay: number): void {
    this.#cancelPending();
    if (!this.#opacity) return;
    this.#hideTimer = this.platform.setTimeout(() => {
      this.#hideTimer = undefined;
      const start = this.platform.now();
      const initialOpacity = this.#opacity;
      const fade = (): void => {
        this.#fadeFrame = undefined;
        if (this.#disposed) return;
        this.#opacity = initialOpacity * Math.max(0, 1 - (this.platform.now() - start) / fadeDuration);
        this.invalidate();
        if (!this.#disposed && !this.#hovered && !this.#dragging && this.#hideTimer === undefined && this.#opacity > 0) {
          this.#fadeFrame = this.platform.requestAnimationFrame(fade);
        }
      };
      this.#fadeFrame = this.platform.requestAnimationFrame(fade);
    }, delay);
  }

  #cancelPending(): void {
    if (this.#hideTimer !== undefined) this.platform.clearTimeout(this.#hideTimer);
    if (this.#fadeFrame !== undefined) this.platform.cancelAnimationFrame(this.#fadeFrame);
    this.#hideTimer = undefined;
    this.#fadeFrame = undefined;
  }

  #notify(previous: HorizontalScrollbarAppearance): void {
    const next = this.appearance;
    if (previous.opacity !== next.opacity || previous.expanded !== next.expanded || previous.dragging !== next.dragging) {
      this.invalidate();
    }
  }
}

/** Geometry and coordinate mapping shared by scrollable document blocks. */
export function horizontalScrollbarGeometry(width: number, contentWidth: number, offsetX: number) {
  const maxOffset = Math.max(0, contentWidth - width);
  const thumbWidth = width > 0 ? Math.min(width, Math.max(24, width * width / Math.max(width, contentWidth))) : 0;
  const travel = Math.max(0, width - thumbWidth);
  return {
    thumbWidth,
    thumbX: maxOffset > 0 ? Math.min(maxOffset, Math.max(0, offsetX)) / maxOffset * travel : 0,
    toOffset: (thumbX: number) => travel > 0 ? Math.min(travel, Math.max(0, thumbX)) / travel * maxOffset : 0,
  };
}

/** Converts a scrollbar press and its subsequent drag positions into content offsets. */
export function beginHorizontalScrollbarDrag(width: number, contentWidth: number, offsetX: number, pointerX: number) {
  const geometry = horizontalScrollbarGeometry(width, contentWidth, offsetX);
  const withinThumb = pointerX >= geometry.thumbX && pointerX <= geometry.thumbX + geometry.thumbWidth;
  const grab = withinThumb ? pointerX - geometry.thumbX : geometry.thumbWidth / 2;
  return { offsetX: withinThumb ? offsetX : geometry.toOffset(pointerX - grab), toOffset: (x: number) => geometry.toOffset(x - grab) };
}

/** Paints a horizontal scrollbar using the same geometry as its pointer input. */
export function paintHorizontalScrollbar(context: RenderContext, x: number, y: number, width: number, contentWidth: number, offsetX: number, appearance: HorizontalScrollbarAppearance): void {
  if (contentWidth <= width || width <= 0 || appearance.opacity <= 0) return;
  const { thumbX, thumbWidth } = horizontalScrollbarGeometry(width, contentWidth, offsetX);
  context.save();
  if (appearance.expanded) {
    context.setFillStyle(`rgba(0, 0, 0, ${0.07 * appearance.opacity})`);
    paintCapsule(context, x, y, width, horizontalScrollbarHeight);
  }
  const thumbHeight = appearance.expanded ? 10 : 6;
  const alpha = appearance.dragging ? 0.65 : appearance.expanded ? 0.5 : 0.38;
  context.setFillStyle(`rgba(0, 0, 0, ${alpha * appearance.opacity})`);
  paintCapsule(context, x + thumbX, y + (horizontalScrollbarHeight - thumbHeight) / 2, thumbWidth, thumbHeight);
  context.restore();
}

/** Draws rounded caps using the path primitives supported by every render backend. */
function paintCapsule(context: RenderContext, x: number, y: number, width: number, height: number): void {
  if (width <= 0 || height <= 0) return;
  const radius = Math.min(width, height) / 2;
  const centerY = y + height / 2;
  context.beginPath();
  context.moveTo(x + width - radius, centerY - radius);
  const segments = 10;
  for (let i = 1; i <= segments; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / segments;
    context.lineTo(x + width - radius + radius * Math.cos(angle), centerY + radius * Math.sin(angle));
  }
  for (let i = 0; i <= segments; i++) {
    const angle = Math.PI / 2 + i * Math.PI / segments;
    context.lineTo(x + radius + radius * Math.cos(angle), centerY + radius * Math.sin(angle));
  }
  context.closePath();
  context.fill();
}
