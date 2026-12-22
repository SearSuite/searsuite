import { SearError } from '@searsuite/sear-foundation-error';
import { type EmbeddedEditorView, type EmbeddedEditorViewFactory, type EmbeddedEditorViewRequest } from './EmbeddedEditorView';

/** Host-composed registry shared by nested editor presentations. */
export class EmbeddedEditorViewRegistry {
  public static readonly symbol = Symbol.for('EmbeddedEditorViewRegistry');
  readonly #factories = new Map<string, EmbeddedEditorViewFactory>();

  public constructor(factories: readonly EmbeddedEditorViewFactory[]) {
    for (const factory of factories) {
      if (this.#factories.has(factory.type))
        throw new SearError('Duplicate embedded editor type.', { type: factory.type });
      this.#factories.set(factory.type, factory);
    }
  }

  public mount(request: EmbeddedEditorViewRequest): EmbeddedEditorView {
    const { reference, ancestry } = request;
    if (ancestry.some((entry) => entry.type === reference.type && entry.resourceId === reference.resourceId))
      throw new SearError('Cyclic embedded editor resource.', { reference, ancestry });
    const factory = this.#factories.get(reference.type);
    if (!factory) throw new SearError('No embedded editor view registered.', { reference });
    return factory.mount({ ...request, ancestry: [...ancestry, reference] });
  }
}
