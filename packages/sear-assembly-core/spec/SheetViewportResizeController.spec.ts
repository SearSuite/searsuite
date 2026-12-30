import { type Platform } from '@searsuite/sear-foundation-platform';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { ViewportPlugin } from '@searsuite/sear-render-scroll';
import { SheetViewportResizeController } from '../src/SheetViewportResizeController';
import { type SheetLifecycleContext } from '../src/SheetLifecycleController';

describe('SheetViewportResizeController', () => {
  it('performs a complete initial viewport refresh even when dimensions are unchanged', () => {
    const stopObserving = jest.fn();
    const platform = new NodePlatform();
    jest.spyOn(platform, 'observeResize').mockReturnValue(stopObserving);
    const plugin = { key: { key: 'grid' }, onResize: jest.fn() };
    const core = {
      renderEngine: {
        renderContext: { getViewScale: () => 1 },
        scrollManager: {
          getShape: jest.fn(() => [100, 80]),
          resize: jest.fn(),
        },
        resize: jest.fn(),
        render: jest.fn(),
      },
      configEngine: { getDefaultConfig: () => ({ devicePixelRatio: 2 }) },
      getViewExtensions: () => ({
        forEach: (callback: (value: typeof plugin) => void) => callback(plugin),
      }),
      refreshViewport: jest.fn(),
    };
    const refreshSheetBoundaries = jest.fn();
    const viewport = new ViewportPlugin(platform);
    viewport.initialize({ target: {} });
    const controller = new SheetViewportResizeController(viewport);
    controller.setResizeExecutor(({ width, height }) => controller.applyViewportResize(width, height));

    controller.start({
      core,
      refreshSheetBoundaries,
    } as unknown as SheetLifecycleContext);

    expect(core.renderEngine.resize).toHaveBeenCalledWith(100, 80, 2);
    expect(core.renderEngine.scrollManager.resize).toHaveBeenCalledWith(100, 80);
    expect(refreshSheetBoundaries).toHaveBeenCalledTimes(1);
    expect(plugin.onResize).toHaveBeenCalledTimes(1);
    expect(core.refreshViewport).toHaveBeenCalledTimes(1);
    controller.destroy();
    viewport.dispose();
    expect(stopObserving).toHaveBeenCalledTimes(1);
  });

  it('skips invalid and unchanged resize notifications, refreshes changed dimensions, and releases observer state', () => {
    let notify: ((size: { width: number; height: number }) => void) | undefined;
    const stopObserving = jest.fn();
    const platform: Platform = new NodePlatform();
    jest.spyOn(platform, 'observeResize').mockImplementation((_target, callback) => {
      notify = callback;
      return stopObserving;
    });
    const rendered = { key: { key: 'rendered' }, onResize: jest.fn(), render: jest.fn(() => []) };
    const nonRendered = { key: { key: 'no-render' }, onResize: jest.fn() };
    const core = {
      renderEngine: {
        renderContext: { getViewScale: () => 1 },
        scrollManager: { getShape: jest.fn(() => [100, 80]), resize: jest.fn() },
        resize: jest.fn(),
        render: jest.fn(),
      },
      configEngine: { getDefaultConfig: () => ({ devicePixelRatio: 1 }) },
      getViewExtensions: () => ({
        forEach: (callback: (plugin: typeof rendered | typeof nonRendered) => void) => {
          callback(rendered);
          callback(nonRendered);
        },
      }),
      refreshViewport: jest.fn(),
    };
    const refreshSheetBoundaries = jest.fn();
    const viewport = new ViewportPlugin(platform);
    viewport.initialize({ target: {} });
    const controller = new SheetViewportResizeController(viewport);
    controller.setResizeExecutor(({ width, height }) => controller.applyViewportResize(width, height));

    controller.start({ core, refreshSheetBoundaries } as unknown as SheetLifecycleContext);
    controller.start({ core, refreshSheetBoundaries } as unknown as SheetLifecycleContext);
    notify?.({ width: 0, height: 80 });
    notify?.({ width: 100, height: 80 });
    notify?.({ width: 120, height: 90 });

    expect(platform.observeResize).toHaveBeenCalledTimes(1);
    expect(core.renderEngine.resize).toHaveBeenLastCalledWith(120, 90, 1);
    expect(rendered.onResize).toHaveBeenCalledTimes(2);
    expect(nonRendered.onResize).toHaveBeenCalledTimes(2);
    expect(core.refreshViewport).toHaveBeenCalledTimes(2);
    core.renderEngine.renderContext.getViewScale = () => 2;
    notify?.({ width: 140, height: 100 });
    expect(core.renderEngine.resize).toHaveBeenLastCalledWith(140, 100, 1);
    expect(core.renderEngine.scrollManager.resize).toHaveBeenLastCalledWith(70, 50);
    controller.destroy();
    controller.destroy();
    viewport.dispose();
    notify?.({ width: 240, height: 200 });
    expect(core.refreshViewport).toHaveBeenCalledTimes(3);
    expect(stopObserving).toHaveBeenCalledTimes(1);
  });
});
