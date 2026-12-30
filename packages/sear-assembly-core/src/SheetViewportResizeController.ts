import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { ViewportPlugin, isViewportSizeValid, type ViewportSize } from '@searsuite/sear-render-scroll';
import { type SheetLifecycleContext, type SheetLifecycleController } from './SheetLifecycleController';
import { type SheetConfig } from '@searsuite/sear-assembly-config';
import { SearError } from '@searsuite/sear-foundation-error';

/** Applies host viewport changes to the zoomed Sheet grid and its culled nodes. */
@Injectable()
export class SheetViewportResizeController implements SheetLifecycleController {
  /** Identifies the resize controller in one Sheet presentation. */
  public static readonly symbol = Symbol.for('SheetViewportResizeController');
  readonly #viewport: ViewportPlugin;
  #context: SheetLifecycleContext | undefined;
  #stopObserving: (() => void) | undefined;
  #resizeExecutor: ((size: ViewportSize) => void) | undefined;
  #hostSize: ViewportSize | undefined;

  /** Receive host size changes through the shared viewport plugin. */
  constructor(@Inject(ViewportPlugin.symbol) viewport: ViewportPlugin) {
    this.#viewport = viewport;
  }

  /** Routes platform resize notifications through the owning editor's command bus. */
  setResizeExecutor(executor: (size: ViewportSize) => void): void {
    if (this.#resizeExecutor || this.#context)
      throw new SearError('Sheet viewport resize executor is already configured.');
    this.#resizeExecutor = executor;
  }

  /** Always rebuild once after initial layout, including a restored zoom session. */
  start(context: SheetLifecycleContext): void {
    if (this.#context) return;
    const resize = this.#resizeExecutor;
    if (!resize) throw new SearError('Missing Sheet viewport resize command.');
    this.#context = context;
    const { renderEngine } = context.core;
    const [width, height] = renderEngine.scrollManager.getShape();
    const scale = renderEngine.renderContext.getViewScale();
    const initial = { width: width * scale, height: height * scale };
    if (isViewportSizeValid(initial)) resize(initial);
    this.#stopObserving = this.#viewport.register({
      key: SheetViewportResizeController.symbol,
      priority: 0,
      current: () => this.#hostSize ?? initial,
      resize,
    });
  }

  /** Stop observing the viewport and release the current sheet context. */
  destroy(): void {
    this.#stopObserving?.();
    this.#stopObserving = undefined;
    this.#context = undefined;
    this.#hostSize = undefined;
  }

  /** Backing stores use host units. Scroll boundaries and visible cells use zoomed world units. */
  applyViewportResize(width: number, height: number, rasterScale?: number): void {
    const context = this.#context;
    if (!context || !isViewportSizeValid({ width, height })) return;
    const { core } = context;
    this.#hostSize = { width, height };
    const scale = core.renderEngine.renderContext.getViewScale();
    const density = rasterScale ?? (core.configEngine.getDefaultConfig() as Partial<SheetConfig>).devicePixelRatio ?? 4;
    core.renderEngine.scrollManager.resize(width / scale, height / scale);
    core.renderEngine.resize(width, height, density);
    context.refreshSheetBoundaries();
    core.getViewExtensions().forEach((plugin) => plugin.onResize?.());
    core.refreshViewport();
  }
}
