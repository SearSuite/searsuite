import { type DocSelectionPoint } from '@searsuite/sear-domain-doc';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import {
  type ShortcutHandlers,
  FocusPlugin, ShortcutPlugin, ClipboardPlugin,
  type TextInputHandlers,
  type TextClipboardHandlers,
} from '@searsuite/sear-render-input';
import { type CoordinatePoint } from '@searsuite/sear-render-context';
import { type DocKeyboardHandlerScope, type DocPointerInput } from './DocViewCapabilities';

/** Native input contributions owned by an embedded presentation. */
export interface DocEmbeddedInputOwner {
  readonly isActive: () => boolean;
  readonly text?: TextInputHandlers;
  readonly keyboard?: ShortcutHandlers;
  readonly clipboard?: TextClipboardHandlers;
  readonly getCaret?: () => CoordinatePoint | undefined;
}

/** A visual container publishes logical selection points in the outer document. */
export type DocSelectionPointResolver = (pointer: DocPointerInput) => DocSelectionPoint | undefined;

interface DocSurfacePointerHandlers {
  readonly onPointer: (name: string, pointer: DocPointerInput, view: CoordinatePoint) => void;
  readonly onLeave: () => void;
}

/** Registry that lets multiple document plugins contribute handlers to single-subscription input adapters. */
@Injectable()
export class DocInputBindingRegistry {
  /** DI token for resolving the input binding registry. */
  public static readonly symbol = Symbol.for('DocInputBindingRegistry');

  readonly #owners = new Map<string | symbol, DocEmbeddedInputOwner>();
  readonly #releases = new Set<() => void>();
  readonly #focus: FocusPlugin;
  readonly #shortcuts: ShortcutPlugin;
  readonly #clipboard: ClipboardPlugin;

  public constructor(
    @Inject(FocusPlugin.symbol) focus: FocusPlugin,
    @Inject(ShortcutPlugin.symbol) shortcuts: ShortcutPlugin,
    @Inject(ClipboardPlugin.symbol) clipboard: ClipboardPlugin,
  ) {
    this.#focus = focus;
    this.#shortcuts = shortcuts;
    this.#clipboard = clipboard;
  }

  readonly #surfacePointers = new Set<DocSurfacePointerHandlers>();
  readonly #selectionPoints = new Set<DocSelectionPointResolver>();
  #isCommandExecuting: (() => boolean) | null = null;
  #isTearingDown: (() => boolean) | null = null;
  #destroyed = false;

  /** Closes registration changes after editor startup. */
  public enforceCommandBoundary(isCommandExecuting: () => boolean, isTearingDown: () => boolean): void {
    if (this.#isCommandExecuting) throw new SearError('Doc input binding command boundary is already installed.');
    this.#isCommandExecuting = isCommandExecuting;
    this.#isTearingDown = isTearingDown;
    Object.freeze(this);
  }

  #assertWritable(allowTeardown = false): void {
    if (this.#destroyed) throw new SearError('Doc input bindings have been destroyed.');
    if (this.#isCommandExecuting && !this.#isCommandExecuting() && !(allowTeardown && this.#isTearingDown?.())) {
      throw new SearError('Doc input bindings must change through editor.commands.run(...).');
    }
  }

  /** Bind a document text or composition feature to the main content scope. */
  public registerTextHandlers(handlers: TextInputHandlers): () => void {
    this.#assertWritable();
    return this.#track(this.#focus.registerText(Symbol('doc.text'), handlers));
  }

  /** Document-specific intents share the common shortcut priority and scope rules. */
  public registerKeyboardHandlers(
    handlers: ShortcutHandlers,
    { priority, scope }: DocKeyboardHandlerScope = { priority: 10 },
  ): () => void {
    this.#assertWritable();
    return this.#track(this.#shortcuts.bind(Symbol('doc.keys'), priority, handlers, scope));
  }

  /** Couple the projected caret, clipboard and commands to one embedded focus contribution. */
  public registerEmbeddedInputOwner(owner: DocEmbeddedInputOwner): () => void {
    this.#assertWritable();
    const key = Symbol('doc.embedded');
    const releases = [this.#focus.register({ key, priority: 100, when: owner.isActive, ...(owner.text ? { text: owner.text } : {}) })];
    try {
      if (owner.keyboard) releases.push(this.#shortcuts.bind(key, 100, owner.keyboard, key));
      if (owner.clipboard) releases.push(this.#clipboard.register({ key, priority: 100, scope: key, handlers: owner.clipboard }));
      this.#owners.set(key, Object.freeze({ ...owner }));
    } catch (error) {
      releases.reverse().forEach((release) => release());
      throw error;
    }
    return this.#track(() => {
      this.#owners.delete(key);
      releases.reverse().forEach((release) => release());
    });
  }

  #track(release: () => void): () => void {
    this.#releases.add(release);
    return () => {
      if (!this.#releases.has(release)) return;
      this.#assertWritable(true);
      release();
      this.#releases.delete(release);
    };
  }

  /** Subscribes an embedded viewport to the editor's captured pointer stream. */
  public registerSurfacePointer(
    onPointer: DocSurfacePointerHandlers['onPointer'],
    onLeave: DocSurfacePointerHandlers['onLeave'],
  ): () => void {
    this.#assertWritable();
    const handlers = { onPointer, onLeave };
    this.#surfacePointers.add(handlers);
    return () => {
      if (!this.#surfacePointers.has(handlers)) return;
      this.#assertWritable(true);
      this.#surfacePointers.delete(handlers);
    };
  }

  /** Preserves capture order and lets a gesture owner stop the remaining contributions. */
  public createSurfacePointerHandlers(): DocSurfacePointerHandlers {
    return {
      onPointer: (name, pointer, view) => {
        let claimed = false;
        const event = {
          ...pointer,
          stopImmediatePropagation: () => {
            claimed = true;
            pointer.stopImmediatePropagation?.();
          },
        };
        for (const handlers of this.#surfacePointers) {
          handlers.onPointer(name, event, view);
          if (claimed) break;
        }
      },
      onLeave: () => {
        for (const handlers of this.#surfacePointers) handlers.onLeave();
      },
    };
  }

  /** Registers a container's hit-test projection into the common document selection protocol. */
  public registerSelectionPoint(resolver: DocSelectionPointResolver): () => void {
    this.#assertWritable();
    this.#selectionPoints.add(resolver);
    return () => {
      if (!this.#selectionPoints.has(resolver)) return;
      this.#assertWritable(true);
      this.#selectionPoints.delete(resolver);
    };
  }

  /** Reads a logical point from a mounted container before falling back to text hit testing. */
  public resolveSelectionPoint(pointer: DocPointerInput): DocSelectionPoint | undefined {
    for (const resolve of this.#selectionPoints) {
      const point = resolve(pointer);
      if (point) return point;
    }
    return undefined;
  }

  /** Returns the active embedded input contribution, if any. */
  public getEmbeddedInputOwner(): DocEmbeddedInputOwner | undefined {
    const active = this.#focus.active;
    return active === undefined ? undefined : this.#owners.get(active);
  }

  /** Reports whether native input belongs to an embedded view. */
  public hasEmbeddedInputOwner(): boolean {
    return this.getEmbeddedInputOwner() !== undefined;
  }

  /** Releases all document contributions without detaching another feature's shared adapter. */
  public clear(): void {
    this.#assertWritable(true);
    for (const release of this.#releases) release();
    this.#releases.clear();
    this.#surfacePointers.clear();
    this.#selectionPoints.clear();
    this.#destroyed = true;
  }
}
