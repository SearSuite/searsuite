import {
  PluginKey, PresentationContributions, PresentationPlugin, type PresentationContribution,
} from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';

/** Physical layout size in host view units, independent of document zoom and pixel density. */
export interface ViewportSize {
  /** Horizontal extent of the mounted surface in host view units. */
  readonly width: number;
  /** Vertical extent of the mounted surface in host view units. */
  readonly height: number;
}

export interface ViewportContribution extends PresentationContribution {
  /** An owner may already have a size from an explicit resize command or session restore. */
  readonly current?: () => ViewportSize;
  /** Dispatch the owning editor's typed resize command. */
  readonly resize: (size: ViewportSize) => void;
}

/** Check that both dimensions are finite and strictly positive before resizing. */
export function isViewportSizeValid({ width, height }: ViewportSize): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}

/** Shares one native resize observer across all interested features on a mounted surface. */
@Injectable()
export class ViewportPlugin extends PresentationPlugin<{ readonly target: unknown }> {
  /** DI token for the editor-local ViewportPlugin. */
  public static readonly symbol = Symbol.for('ViewportPlugin');
  readonly #platform: Platform;
  readonly #owners = new PresentationContributions<ViewportContribution>(() => this.#syncObserver());
  #target: unknown;
  #stop: (() => void) | undefined;
  #last: ViewportSize | undefined;

  /** Use the host platform's resize observer for this editor's surface. */
  public constructor(@Inject(Platform.symbol) platform: Platform) {
    super(new PluginKey('ViewportPlugin'));
    this.#platform = platform;
  }

  protected onInitialize({ target }: { readonly target: unknown }): () => void {
    this.#target = target;
    this.#syncObserver();
    return () => {
      this.#owners.clear();
      this.#target = undefined;
      this.#syncObserver();
    };
  }

  /** Require the editor's write permission for later registrations and removals. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#owners.enforceRegistrationBoundary(assertWrite);
  }

  /** Register a resize owner and release its subscription through the returned cleanup. */
  public register(owner: ViewportContribution): () => void {
    if (this.disposed) throw new SearError('Viewport plugin has been disposed.');
    return this.#owners.register(owner);
  }

  #syncObserver(): void {
    this.#last = undefined;
    if (this.#target != null && this.#owners.ordered.length) {
      this.#stop ??= this.#platform.observeResize(this.#target, this.#onResize);
      return;
    }
    const stop = this.#stop;
    this.#stop = undefined;
    stop?.();
  }

  readonly #onResize = (size: ViewportSize): void => {
    if (this.disposed || !isViewportSizeValid(size)) return;
    const { width, height } = size;
    const next = Object.freeze({ width, height });
    for (const owner of this.#owners.ordered) {
      const previous = owner.current?.() ?? this.#last;
      if (previous?.width === width && previous.height === height) continue;
      owner.resize(next);
    }
    this.#last = next;
  };
}
