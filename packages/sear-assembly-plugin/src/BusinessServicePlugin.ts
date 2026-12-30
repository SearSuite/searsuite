import { SearError } from '@searsuite/sear-foundation-error';
import { PluginKey } from './PluginKey';

/**
 * A state-independent business plugin with one editor-local domain binding.
 * Only its owning adapter gets the disposer. A retained DI reader cannot release a live editor's plugin.
 */
export abstract class BusinessServicePlugin {
  /** Identifies the service within one editor. */
  public readonly key: PluginKey;
  #phase: 'available' | 'active' | 'disposed' = 'available';

  protected constructor(name: string) {
    this.key = new PluginKey(name);
  }

  /** Whether the domain owner has released this service's binding. */
  public get disposed(): boolean {
    return this.#phase === 'disposed';
  }

  protected initialize(release: () => void): () => void {
    if (this.#phase !== 'available')
      throw new SearError('Business plugin registration is closed.', { key: this.key.key });
    this.#phase = 'active';
    return () => {
      if (this.#phase === 'disposed') return;
      this.#phase = 'disposed';
      release();
    };
  }
}
