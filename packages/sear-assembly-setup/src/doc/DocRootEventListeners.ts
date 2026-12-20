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

/** Forwards native pointer events to an embedded viewport before other Doc handlers. */
export function addDocEmbeddedPointerListeners(
  platform: Platform,
  root: unknown,
  onPointer: (name: string, pointer: DocPointerInput) => void,
  onLeave: () => void,
): () => void {
  const names = [PlatformEventName.MouseMove, PlatformEventName.MouseUp, PlatformEventName.Click, PlatformEventName.DoubleClick];
  const disposers = names.map((name) => platform.addEventListener(root, name, (event) => {
    const pointer = readDocPointerInput(event);
    if (pointer) onPointer(name, pointer);
  }, { capture: true }));
  disposers.push(addRootListener(platform, root, PlatformEventName.MouseLeave, onLeave));
  return () => {
    for (const dispose of disposers.reverse()) dispose();
  };
}

/** Gives an embedded viewport first refusal of horizontal wheel gestures. */
export function addDocEmbeddedWheelListener(
  platform: Platform,
  root: unknown,
  onScroll: (pointer: DocPointerInput, deltaX: number) => boolean,
): () => void {
  return platform.addEventListener(root, PlatformEventName.Wheel, (event) => {
    const pointer = readDocPointerInput(event);
    if (!pointer) return;
    const wheel = event as { deltaX?: number; deltaY?: number };
    const x = wheel.deltaX ?? 0;
    const y = wheel.deltaY ?? 0;
    const delta = pointer.shiftKey && x === 0 ? y : Math.abs(x) > Math.abs(y) ? x : 0;
    if (delta && onScroll(pointer, delta)) {
      pointer.preventDefault();
      pointer.stopImmediatePropagation?.();
    }
  }, { capture: true });
}

/** Binds platform pointer-drag events for document interaction runtimes. */
export function addDocPointerDragListeners(
  platform: Platform,
  root: unknown,
  handlers: DocPointerDragHandlers,
): () => void {
  const disposers = [
    addRootListener(platform, root, PlatformEventName.MouseDown, function handleDocPointerDragStart(event): void {
      const pointer = readDocPointerInput(event);
      if (pointer) handlers.onStart(pointer);
    }),
    addRootListener(platform, root, PlatformEventName.MouseMove, function handleDocPointerDragMove(event): void {
      const pointer = readDocPointerInput(event);
      if (pointer) handlers.onMove(pointer);
    }),
    addRootListener(platform, root, PlatformEventName.MouseUp, function handleDocPointerDragEnd(): void {
      handlers.onEnd();
    }),
  ];
  return function disposeDocPointerDragListeners(): void {
    for (const dispose of disposers.splice(0).reverse()) dispose();
  };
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
