import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import {
  EditorLifecycleStack,
  PluginKey,
  PresentationContributions,
  PresentationPlugin,
  type PresentationContribution,
} from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import type { PositionRectProps } from '@searsuite/sear-foundation-rect';
import { EditorShortcutScope, FocusPlugin, ShortcutPlugin } from '@searsuite/sear-render-input';

type OverlayKey = PresentationContribution['key'];
type Size = Pick<PositionRectProps, 'width' | 'height'>;

/** A host owns the concrete surface, its close effects and the focus target. */
export interface OverlayContribution extends PresentationContribution {
  /** Status notices share the mount's lifetime without capturing focus or consuming Escape. */
  readonly passive?: boolean;
  /** A non-modal surface can yield text and keyboard input without closing. Defaults to modal. */
  readonly ownsFocus?: () => boolean;
  /** Remove the concrete surface and release any resources it owns. */
  readonly onClose: () => void;
  /** Restore the previous focus target when the active overlay closes. */
  readonly restoreFocus?: () => void;
}

/** Open a registered surface, or bring it to the front of its priority group. */
export const OpenOverlayCommand = defineCommand<'presentation', OverlayKey, void>('presentation.overlay.open');
/** Close a particular surface. Only the top surface may restore focus. */
export const CloseOverlayCommand = defineCommand<'presentation', {
  readonly key: OverlayKey;
  readonly restoreFocus?: boolean;
}, boolean>('presentation.overlay.close');
/** Cancel only the top surface. An expected owner prevents stale native events closing another panel. */
export const CancelOverlayCommand = defineCommand<'presentation', OverlayKey | undefined, boolean>('presentation.overlay.cancel');

/** One ordered stack of transient controls for a presentation, independent of the underlying renderer. */
@Injectable()
export class OverlayPlugin extends PresentationPlugin {
  /** DI token for the editor-local OverlayPlugin. */
  public static readonly symbol = Symbol.for('OverlayPlugin');
  readonly #commands: PresentationCommandBus;
  readonly #focus: FocusPlugin;
  readonly #shortcuts: ShortcutPlugin;
  readonly #stack: OverlayContribution[] = [];
  readonly #owners = new PresentationContributions<OverlayContribution>(() => {
    for (const item of [...this.#stack]) {
      if (!this.#owners.ordered.includes(item)) this.#close(item.key, false);
    }
  });

  /** Route overlay commands, focus ownership and cancellation through this presentation. */
  public constructor(
    @Inject(PresentationCommandBus.symbol) commands: PresentationCommandBus,
    @Inject(FocusPlugin.symbol) focus: FocusPlugin,
    @Inject(ShortcutPlugin.symbol) shortcuts: ShortcutPlugin,
  ) {
    super(new PluginKey('OverlayPlugin'));
    this.#commands = commands;
    this.#focus = focus;
    this.#shortcuts = shortcuts;
  }

  protected onInitialize(): () => void {
    const lifecycle = new EditorLifecycleStack();
    const key = this.key.key;
    lifecycle.add(this.#commands.register(OpenOverlayCommand, (id) => {
      const owner = this.#owners.ordered.find((entry) => entry.key === id);
      if (!owner) throw new SearError('Cannot open an unregistered overlay.', { key: String(id) });
      const old = this.#stack.indexOf(owner);
      if (old >= 0) this.#stack.splice(old, 1);
      const index = this.#stack.findIndex((entry) => entry.priority <= owner.priority);
      this.#stack.splice(index < 0 ? this.#stack.length : index, 0, owner);
    }));
    lifecycle.add(this.#commands.register(CloseOverlayCommand, ({ key, restoreFocus }) =>
      this.#close(key, restoreFocus === true)));
    lifecycle.add(this.#commands.register(CancelOverlayCommand, (expected) => {
      const current = this.active;
      return current !== undefined && (expected === undefined || expected === current) && this.#close(current, true);
    }));
    lifecycle.add(this.#focus.register({ key, priority: 1000, when: () => this.ownsFocus }));
    lifecycle.add(this.#shortcuts.register({
      key, priority: 1000, scope: EditorShortcutScope,
      when: () => this.active !== undefined,
      handle: (event) => event.key === 'Escape' && this.#commands.run(CancelOverlayCommand, undefined).result,
    }));
    return () => {
      this.#owners.clear();
      for (const item of this.#stack.splice(0).reverse()) lifecycle.add(item.onClose);
      lifecycle.dispose();
    };
  }

  /** Restricts registration to assembly, authorized commands and teardown. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#owners.enforceRegistrationBoundary(assertWrite);
  }

  /** The feature retains the disposer for the lifetime of its presentation. */
  public register(owner: OverlayContribution): () => void {
    if (this.disposed) throw new SearError('Overlay plugin has been disposed.');
    return this.#owners.register(owner);
  }

  /** Current top surface, ordered first by priority and then by most recent open. */
  public get active(): OverlayKey | undefined {
    return this.#stack.find((owner) => !owner.passive)?.key;
  }

  /** An open non-modal control leaves underlying input available unless another surface still owns focus. */
  public get ownsFocus(): boolean {
    for (const owner of this.#stack) {
      if (!owner.passive && (owner.ownsFocus?.() ?? true)) return true;
    }
    return false;
  }

  #close(key: OverlayKey, restoreFocus: boolean): boolean {
    const index = this.#stack.findIndex((entry) => entry.key === key);
    if (index < 0) return false;
    const shouldRestore = restoreFocus && this.active === key;
    const [owner] = this.#stack.splice(index, 1);
    const next = this.active;
    owner.onClose();
    if (shouldRestore && next === this.active) owner.restoreFocus?.();
    return true;
  }
}

/** Positions a point menu or flips a control's panel above its anchor when the lower edge is crowded. */
export function placeOverlay(
  anchor: PositionRectProps,
  panel: Size,
  viewport: Size,
  options: { readonly gap?: number; readonly inset?: number; readonly preferRight?: boolean } = {},
): { x: number; y: number } {
  const { gap = 6, inset = 8, preferRight = false } = options;
  const right = anchor.x + anchor.width + gap;
  const below = anchor.y + anchor.height + gap;
  const maximumX = viewport.width - panel.width - inset;
  const maximumY = viewport.height - panel.height - inset;
  const side = preferRight && right <= maximumX;
  const above = anchor.y - panel.height - gap;
  const top = side ? anchor.y : below > maximumY && above >= inset ? above : below;
  return {
    x: Math.max(inset, Math.min(side ? right : anchor.x, maximumX)),
    y: Math.max(inset, Math.min(top, maximumY)),
  };
}
