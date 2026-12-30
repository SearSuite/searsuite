import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type RenderContext } from './RenderContext';
import { type EmbeddedEditorReference, type EmbeddedEditorView } from './EmbeddedEditorView';
import { type EmbeddedEditorViewRegistry } from './EmbeddedEditorViewRegistry';

/** Retains one mounted resource presentation across host geometry and paint changes. */
export class EmbeddedEditorViewSlot {
  #view: EmbeddedEditorView | undefined;

  /** Bind a retained slot to a resource, a view registry and the host's ancestry. */
  public constructor(
    private readonly registry: EmbeddedEditorViewRegistry,
    private readonly reference: EmbeddedEditorReference,
    private readonly ancestry: readonly EmbeddedEditorReference[],
  ) {}

  /** Mount the resource on first use and prepare its target at the host's effective scale. */
  public prepare(context: RenderContext, rect: PositionRectProps): ReturnType<RenderContext['getRenderTarget']> {
    this.#view ??= this.registry.mount({ reference: this.reference, ancestry: this.ancestry, context, viewport: rect });
    return this.#view.prepare(context.getRasterScale() * context.getViewScale(), rect);
  }

  /** Release the mounted view so the next preparation starts a new presentation. */
  public destroy(): void {
    const view = this.#view;
    this.#view = undefined;
    view?.destroy();
  }
}
