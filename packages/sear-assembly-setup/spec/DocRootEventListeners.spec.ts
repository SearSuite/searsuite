import { EditorLifecycleErrorCode } from '@searsuite/sear-assembly-plugin';
import { type Platform, PlatformEventName } from '@searsuite/sear-foundation-platform';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import { addDocSurfacePointerListeners } from '../src/doc/DocRootEventListeners';

const { MouseDown, MouseMove, MouseUp, Click, DoubleClick, MouseLeave } = PlatformEventName;

describe('Doc pointer listeners', () => {
  const events = [MouseDown, MouseMove, MouseUp, Click, DoubleClick, MouseLeave];
  const attach = (platform: Platform) => addDocSurfacePointerListeners(platform, {}, jest.fn(), jest.fn(), jest.fn());

  it('releases earlier listeners when a later subscription fails', () => {
    const platform = new NodePlatform();
    const released: string[] = [];
    jest.spyOn(platform, 'addEventListener').mockImplementation((_target, name) => {
      if (name === MouseUp) throw new Error('Failed to attach');
      return () => released.push(name);
    });

    expect(() => attach(platform)).toThrow('Failed to attach');
    expect(released).toEqual(events.slice(0, events.indexOf(MouseUp)).reverse());
  });

  it('attempts every removal exactly once even when one disposer fails', () => {
    const platform = new NodePlatform();
    const released: string[] = [];
    jest.spyOn(platform, 'addEventListener').mockImplementation((_target, name) => () => {
      released.push(name);
      if (name === MouseUp) throw new Error('Failed to remove');
    });

    const dispose = attach(platform);
    expect(dispose).toThrow('Failed to remove');
    dispose();
    expect(released).toEqual([...events].reverse());
  });

  it('reports both the registration failure and any failure while rolling back', () => {
    const platform = new NodePlatform();
    const setup = new Error('Failed to attach');
    const cleanup = new Error('Failed to remove');
    jest.spyOn(platform, 'addEventListener').mockImplementation((_target, name) => {
      if (name === MouseUp) throw setup;
      return () => {
        if (name === MouseMove) throw cleanup;
      };
    });

    expect(() => attach(platform)).toThrow(
      expect.objectContaining({
        code: EditorLifecycleErrorCode.SetupAndCleanupFailed,
        cause: setup,
        details: { errors: [setup, cleanup] },
      }),
    );
  });
});
