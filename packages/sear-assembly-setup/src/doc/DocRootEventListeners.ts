import { EditorLifecycleError, EditorLifecycleErrorCode, EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { Platform, PlatformEventName } from '@searsuite/sear-foundation-platform';
import { type PointerInput, type PointerPosition } from '@searsuite/sear-render-cursor';

function attachDocListeners(register: (listeners: EditorLifecycleStack) => void): () => void {
  const listeners = new EditorLifecycleStack();
  try {
    register(listeners);
  } catch (setupError) {
    try {
      listeners.dispose();
    } catch (cleanupError) {
      throw new EditorLifecycleError(
        EditorLifecycleErrorCode.SetupAndCleanupFailed,
        'Doc pointer listener setup and cleanup both failed.',
        { errors: [setupError, cleanupError] },
        { cause: setupError },
      );
    }
    throw setupError;
  }
  return () => listeners.dispose();
}

const rootInputs = [
  [PlatformEventName.MouseDown, 'down'],
  [PlatformEventName.MouseMove, 'move'],
  [PlatformEventName.MouseUp, 'up'],
  [PlatformEventName.Click, 'click'],
  [PlatformEventName.DoubleClick, 'dblclick'],
] as const;

/** The native surface owns event suppression and converts client coordinates exactly once. */
export function addDocSurfacePointerListeners(
  platform: Platform,
  root: unknown,
  readOffset: () => PointerPosition,
  dispatch: (input: PointerInput) => boolean,
  onLeave: () => void,
): () => void {
  return attachDocListeners((listeners) => {
    for (const [name, kind] of rootInputs) {
      listeners.add(
        platform.addEventListener(
          root,
          name,
          (event) => {
            if (typeof event !== 'object' || event === null) return;
            const value = event as {
              clientX?: unknown;
              clientY?: unknown;
              button?: unknown;
              buttons?: unknown;
              pointerId?: unknown;
              shiftKey?: unknown;
              altKey?: unknown;
              ctrlKey?: unknown;
              metaKey?: unknown;
              detail?: unknown;
              preventDefault?: () => void;
              stopImmediatePropagation?: () => void;
            };
            if (typeof value.clientX !== 'number' || typeof value.clientY !== 'number') return;
            const offset = readOffset();
            const consumed = dispatch({
              kind,
              position: { x: value.clientX - offset.x, y: value.clientY - offset.y },
              button: typeof value.button === 'number' ? value.button : 0,
              buttons: typeof value.buttons === 'number' ? value.buttons : 0,
              pointerId: typeof value.pointerId === 'number' ? value.pointerId : undefined,
              shiftKey: value.shiftKey === true,
              altKey: value.altKey === true,
              ctrlKey: value.ctrlKey === true,
              metaKey: value.metaKey === true,
              clickCount: typeof value.detail === 'number' ? Math.max(1, value.detail) : 1,
            });
            if (!consumed) return;
            if (typeof value.preventDefault === 'function') value.preventDefault();
            if (typeof value.stopImmediatePropagation === 'function') value.stopImmediatePropagation();
          },
          { capture: true },
        ),
      );
    }
    listeners.add(platform.addEventListener(root, PlatformEventName.MouseLeave, onLeave));
  });
}
