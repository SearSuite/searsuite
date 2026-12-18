import { Injectable } from '@searsuite/sear-foundation-di';
import { StandardColor } from '@searsuite/sear-foundation-utils';
import { RenderContext, type RenderTextDirection } from '@searsuite/sear-render-context';

import { RichTextRunRenderRegistry, type RichTextRunPaintInput } from './RichTextRunRenderRegistry';

/** Paints one contiguous rich-text run using the registered render contributions. */
@Injectable()
export class RichTextRunRenderer {
  readonly #registry: RichTextRunRenderRegistry;

  /** DI token for resolving the run renderer. */
  public static readonly symbol = Symbol.for('RichTextRunRenderer');
  /** Creates a run renderer backed by the render contribution registry. */
  public constructor(registry: RichTextRunRenderRegistry) {
    this.#registry = registry;
  }

  /** Paints one run and restores all renderer state changed by its style plugins. */
  public paint(
    context: RenderContext,
    input: Omit<RichTextRunPaintInput, 'context'> & {
      readonly font: string;
      readonly direction?: RenderTextDirection;
    },
  ): void {
    if (!input.text) return;
    context.save();
    context.setFillStyle(StandardColor.Black);
    context.setStrokeStyle(StandardColor.Black);
    context.setFont(this.#registry.resolveFont(input.font, input.style));
    this.#registry.applyRenderState(context, input.style);
    if (input.direction) context.fillText(input.text, input.x, input.baselineY, undefined, input.direction);
    else context.fillText(input.text, input.x, input.baselineY);
    this.#registry.paintRun({ context, ...input });
    context.restore();
  }
}
