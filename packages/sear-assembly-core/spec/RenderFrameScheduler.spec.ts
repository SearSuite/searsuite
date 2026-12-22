import { type PlatformFrameRequestCallback } from '@searsuite/sear-foundation-platform';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { RenderFrameScheduler } from '../src';

function fixture() {
  const platform = new NodePlatform();
  const callbacks: PlatformFrameRequestCallback[] = [];
  jest.spyOn(platform, 'requestAnimationFrame').mockImplementation((callback) => {
    callbacks.push(callback);
    return callbacks.length;
  });
  jest.spyOn(platform, 'cancelAnimationFrame').mockImplementation(() => {});
  const render = jest.fn();
  return { platform, callbacks, render, scheduler: new RenderFrameScheduler(platform, render) };
}

describe('RenderFrameScheduler', () => {
  it('coalesces requests and permits the next frame after consuming the pending one', () => {
    const { scheduler, callbacks, render } = fixture();
    scheduler.request();
    scheduler.request();
    expect(callbacks).toHaveLength(1);
    expect(render).not.toHaveBeenCalled();
    callbacks[0](0);
    expect(render).toHaveBeenCalledTimes(1);
    scheduler.request();
    callbacks[1](0);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('flushes only once and ignores a cancelled callback even after requesting a new frame', () => {
    const { scheduler, callbacks, render, platform } = fixture();
    scheduler.request();
    expect(scheduler.flush()).toBe(true);
    expect(scheduler.flush()).toBe(false);
    expect(platform.cancelAnimationFrame).toHaveBeenCalledWith(1);
    scheduler.request();
    callbacks[0](0);
    expect(scheduler.pending).toBe(true);
    expect(render).toHaveBeenCalledTimes(1);
    callbacks[1](0);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('reports a failed frame without blocking subsequent rendering', () => {
    const { scheduler, callbacks, render, platform } = fixture();
    const warn = jest.spyOn(platform, 'warn').mockImplementation(() => {});
    render.mockImplementationOnce(() => { throw new Error('paint failed'); });
    scheduler.request();
    callbacks[0](0);
    expect(warn).toHaveBeenCalledWith('Editor render frame failed.', expect.any(Error));
    scheduler.request();
    callbacks[1](0);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('releases pending work on destruction', () => {
    const { scheduler, callbacks, render, platform } = fixture();
    scheduler.request();
    scheduler.destroy();
    scheduler.request();
    callbacks[0](0);
    expect(platform.cancelAnimationFrame).toHaveBeenCalledWith(1);
    expect(callbacks).toHaveLength(1);
    expect(render).not.toHaveBeenCalled();
  });
});
