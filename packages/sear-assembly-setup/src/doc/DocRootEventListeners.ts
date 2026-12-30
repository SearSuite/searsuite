import { EditorLifecycleError, EditorLifecycleErrorCode, EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { Platform, PlatformEventName } from '@searsuite/sear-foundation-platform';
import { type DocPointerDragHandlers, type DocPointerInput } from './DocInteractionRuntime';

/** Adds a root event listener and returns its disposer. */
export function addRootListener(
  platform: Platform,
  root: unknown,
  type: (typeof PlatformEventName)[keyof typeof PlatformEventName],
  listener: (event: unknown) => void,
): () => void {
  return platform.addEventListener(root, type, listener);
}

/** Lets an embedded view claim a pointer press before document selection handles it. */
export function addDocPointerStartCapture(
  platform: Platform,
  root: unknown,
  onStart: (pointer: DocPointerInput) => void,
): () => void {
  return platform.addEventListener(
    root,
    PlatformEventName.MouseDown,
    (event) => {
      const pointer = readDocPointerInput(event);
      if (pointer) onStart(pointer);
    },
    { capture: true },
  );
}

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

/** Samples the surface once, before any embedded viewport can claim a native event. */
export function addDocSurfacePointerListeners(
  platform: Platform,
  root: unknown,
  onPointer: (name: string, pointer: DocPointerInput) => void,
  onLeave: () => void,
): () => void {
  return attachDocListeners((listeners) => {
    for (const name of [
      PlatformEventName.MouseMove,
      PlatformEventName.MouseUp,
      PlatformEventName.Click,
      PlatformEventName.DoubleClick,
    ]) {
      listeners.add(
        platform.addEventListener(
          root,
          name,
          (event) => {
            const pointer = readDocPointerInput(event);
            if (pointer) onPointer(name, pointer);
          },
          { capture: true },
        ),
      );
    }
    listeners.add(addRootListener(platform, root, PlatformEventName.MouseLeave, onLeave));
  });
}

/** Binds platform pointer-drag events for document interaction runtimes. */
export function addDocPointerDragListeners(
  platform: Platform,
  root: unknown,
  handlers: DocPointerDragHandlers,
): () => void {
  return attachDocListeners((listeners) => {
    listeners.add(
      addRootListener(platform, root, PlatformEventName.MouseDown, function handleDocPointerDragStart(event): void {
        const pointer = readDocPointerInput(event);
        if (pointer) handlers.onStart(pointer);
      }),
    );
    listeners.add(
      addRootListener(platform, root, PlatformEventName.MouseMove, function handleDocPointerDragMove(event): void {
        const pointer = readDocPointerInput(event);
        if (pointer) handlers.onMove(pointer);
      }),
    );
    listeners.add(
      addRootListener(platform, root, PlatformEventName.MouseUp, function handleDocPointerDragEnd(): void {
        handlers.onEnd();
      }),
    );
  });
}

function readDocPointerInput(event: unknown): DocPointerInput | null {
  if (typeof event !== 'object' || event === null) return null;
  const value = event as {
    clientX?: unknown;
    clientY?: unknown;
    button?: unknown;
    shiftKey?: unknown;
    altKey?: unknown;
    ctrlKey?: unknown;
    metaKey?: unknown;
    detail?: unknown;
    preventDefault?: unknown;
    stopImmediatePropagation?: unknown;
  };
  if (typeof value.clientX !== 'number' || typeof value.clientY !== 'number') return null;
  return {
    viewX: value.clientX,
    viewY: value.clientY,
    button: typeof value.button === 'number' ? value.button : 0,
    shiftKey: value.shiftKey === true,
    altKey: value.altKey === true,
    ctrlKey: value.ctrlKey === true,
    metaKey: value.metaKey === true,
    clickCount: typeof value.detail === 'number' ? Math.max(1, value.detail) : 1,
    preventDefault: typeof value.preventDefault === 'function' ? value.preventDefault.bind(event) : noopPreventDefault,
    ...(typeof value.stopImmediatePropagation === 'function'
      ? { stopImmediatePropagation: value.stopImmediatePropagation.bind(event) }
      : {}),
  };
}

function noopPreventDefault(): void {
  return void 0;
}
