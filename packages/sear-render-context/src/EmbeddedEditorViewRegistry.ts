import { SearError } from '@searsuite/sear-foundation-error';
import {
  type EmbeddedEditorView,
  type EmbeddedEditorViewFactory,
  type EmbeddedEditorViewRequest,
} from './EmbeddedEditorView';

/** Editor-local registrations shared by nested editor presentations. */
export class EmbeddedEditorViewRegistry {
  /** DI token for the mounted editor's embedded view registry. */
  public static readonly symbol = Symbol.for('EmbeddedEditorViewRegistry');
  readonly #factories = new Map<string, EmbeddedEditorViewFactory>();
  readonly #removals = new Set<(type: string) => void>();
  #assertWrite: (() => void) | undefined;

  /** Seed the registry with at most one factory per editor type. */
  public constructor(factories: readonly EmbeddedEditorViewFactory[] = []) {
    for (const factory of factories) this.register(factory);
  }

  /** Registers one resource presentation and returns its owned disposer. */
  public register(factory: EmbeddedEditorViewFactory): () => void {
    this.#assertWrite?.();
    const type = factory.type;
    if (typeof type !== 'string' || !type.trim() || typeof factory.mount !== 'function')
      throw new SearError('Invalid embedded editor factory.', { type });
    if (this.#factories.has(type)) throw new SearError('Duplicate embedded editor type.', { type });
    this.#factories.set(type, factory);
    let disposed = false;
    return () => {
      if (disposed) return;
      this.#assertWrite?.();
      disposed = true;
      if (this.#factories.get(type) !== factory) return;
      this.#factories.delete(type);
      for (const listener of this.#removals) listener(type);
    };
  }

  /** Closes setup-time registration behind the owning editor's write boundary. */
  public enforceWriteBoundary(assertWrite: () => void): void {
    if (this.#assertWrite) throw new SearError('Embedded editor registry boundary is already installed.');
    this.#assertWrite = assertWrite;
    Object.freeze(this);
  }

  /** Reports whether the current presentation can mount a resource type. */
  public has(type: string): boolean {
    return this.#factories.has(type);
  }

  /** Lets consumers release mounted placements when a resource presentation is removed. */
  public subscribeRemovals(listener: (type: string) => void): () => void {
    this.#removals.add(listener);
    return () => {
      this.#removals.delete(listener);
    };
  }

  /** Check for cycles and dispatch to the matching factory with the extended ancestry. */
  public mount(request: EmbeddedEditorViewRequest): EmbeddedEditorView {
    const { reference, ancestry } = request;
    if (ancestry.some((entry) => entry.type === reference.type && entry.resourceId === reference.resourceId))
      throw new SearError('Cyclic embedded editor resource.', { reference, ancestry });
    const factory = this.#factories.get(reference.type);
    if (!factory) throw new SearError('No embedded editor view registered.', { reference });
    return factory.mount({ ...request, ancestry: [...ancestry, reference] });
  }
}
