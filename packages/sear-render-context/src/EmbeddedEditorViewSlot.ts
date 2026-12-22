import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type RenderContext } from './RenderContext';
import { type EmbeddedEditorReference, type EmbeddedEditorView } from './EmbeddedEditorView';
import { type EmbeddedEditorViewRegistry } from './EmbeddedEditorViewRegistry';

/** Retains one mounted resource presentation across host geometry and paint changes. */
export class EmbeddedEditorViewSlot {
  #view: EmbeddedEditorView | undefined;

  public constructor(
    private readonly registry: EmbeddedEditorViewRegistry,
    private readonly reference: EmbeddedEditorReference,
    private readonly ancestry: readonly EmbeddedEditorReference[],
  ) {}

  public render(context: RenderContext, rect: PositionRectProps): void {
    this.#view ??= this.registry.mount({ reference: this.reference, ancestry: this.ancestry, context, viewport: rect });
    this.#view.render(context, rect);
  }

  public destroy(): void {
    const view = this.#view;
    this.#view = undefined;
    view?.destroy();
  }
}
