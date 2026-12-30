import { Platform, PlatformEventName } from '@searsuite/sear-foundation-platform';
import { PointerPlugin } from '@searsuite/sear-render-cursor';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { TextInput } from '@searsuite/sear-render-input';
import { SearError } from '@searsuite/sear-foundation-error';

import { DocInputBindingRegistry } from './DocInputBindingRegistry';
import { addDocSurfacePointerListeners } from './DocRootEventListeners';
import { DocViewportEnvironment } from './DocViewportEnvironment';

/** Owns standalone document text and pointer adapter subscriptions. */
@Injectable()
export class DocInputAdapterLifecycle {
  readonly #textInput: TextInput;
  readonly #inputBindings: DocInputBindingRegistry;
  readonly #platform: Platform;
  readonly #viewport: DocViewportEnvironment;
  readonly #pointer: PointerPlugin;

  /** DI token for resolving the document input adapter lifecycle. */
  public static readonly symbol = Symbol.for('DocInputAdapterLifecycle');

  #disposePointer: (() => void) | undefined;
  #started = false;
  #destroyed = false;
  #assertCommandWrite: (() => void) | undefined;
  #teardownToken: object | undefined;

  /** Closes input lifecycle changes once the editor has started. */
  public enforceLifecycleBoundary(assertCommandWrite: () => void, teardownToken: object): void {
    if (this.#assertCommandWrite) throw new SearError('Doc input lifecycle boundary is already installed.');
    this.#assertCommandWrite = assertCommandWrite;
    this.#teardownToken = teardownToken;
  }

  /** Creates an input adapter lifecycle owner. */
  public constructor(
    @Inject(TextInput.symbol)
    textInput: TextInput,
    @Inject(DocInputBindingRegistry.symbol)
    inputBindings: DocInputBindingRegistry,
    @Inject(Platform.symbol)
    platform: Platform,
    @Inject(DocViewportEnvironment.symbol)
    viewport: DocViewportEnvironment,
    @Inject(PointerPlugin.symbol)
    pointer: PointerPlugin,
  ) {
    this.#textInput = textInput;
    this.#inputBindings = inputBindings;
    this.#platform = platform;
    this.#viewport = viewport;
    this.#pointer = pointer;
  }

  /** Starts the native input subscriptions. */
  public start(): void {
    if (this.#destroyed) throw new SearError('Doc input lifecycle has been destroyed.');
    if (this.#started) return;
    this.#assertCommandWrite?.();
    this.#started = true;
    const handlers = this.#inputBindings.createSurfacePointerHandlers();
    this.#disposePointer = addDocSurfacePointerListeners(
      this.#platform,
      this.#viewport.getRoot(),
      (name, pointer) => {
        const offset = this.#viewport.readRootViewOffset();
        const view = { x: pointer.viewX - offset.x, y: pointer.viewY - offset.y };
        if (name === PlatformEventName.MouseMove || name === PlatformEventName.MouseUp) {
          this.#pointer.update(view);
          // Reuse the plugin's immutable sample so hover and cursor see exactly the same geometry.
          handlers.onPointer(name, pointer, this.#pointer.position ?? view);
        } else handlers.onPointer(name, pointer, view);
      },
      () => {
        this.#pointer.leave();
        handlers.onLeave();
      },
    );
    this.#textInput.startListener();
  }

  /** Releases input adapter listeners and binding state. */
  public destroy(teardownToken?: object): void {
    if (this.#destroyed) return;
    if (this.#teardownToken && teardownToken !== this.#teardownToken) {
      throw new SearError('Doc input lifecycle cleanup requires its editor owner.');
    }
    this.#destroyed = true;
    if (!this.#started) return;
    this.#started = false;
    this.#disposePointer?.();
    this.#disposePointer = undefined;
    this.#textInput.stopListener();
    this.#inputBindings.clear();
  }
}
