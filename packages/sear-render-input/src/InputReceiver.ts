import { SearError } from '@searsuite/sear-foundation-error';

/** A host stream is exclusive to its presentation. Features register with the owning plugin. */
export class InputReceiver<T extends object> {
  #current: T | undefined;

  public get current(): T | undefined {
    return this.#current;
  }

  public subscribe(receiver: T): () => void {
    if (this.#current) throw new SearError('Input stream is already bound to a presentation.');
    this.#current = receiver;
    let live = true;
    return () => {
      if (!live) return;
      live = false;
      this.#current = undefined;
    };
  }
}
