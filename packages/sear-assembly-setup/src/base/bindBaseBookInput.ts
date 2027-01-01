import type { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { PlatformEventName } from '@searsuite/sear-foundation-platform';
import type { RenderContext } from '@searsuite/sear-render-context';
import type { PointerPlugin } from '@searsuite/sear-render-cursor';
import type { BaseBookEditor } from './BaseBookEditor';
import { HoverBaseNavigationCommand } from './BaseBookViewCommands';

/** Project native input once, then route to the highest priority eligible feature. */
export function bindBaseBookInput(
  { commands }: BaseBookEditor,
  context: RenderContext,
  pointer: PointerPlugin,
  lifecycle: EditorLifecycleStack,
): void {
  for (const [name, kind] of [
    [PlatformEventName.Click, 'click'], [PlatformEventName.MouseMove, 'move'],
    [PlatformEventName.MouseLeave, 'leave'], [PlatformEventName.DoubleClick, 'dblclick'],
    [PlatformEventName.MouseDown, 'down'], [PlatformEventName.MouseUp, 'up'],
  ] as const) {
    if (kind !== 'move' && kind !== 'leave' && !pointer.handles(kind)) continue;
    lifecycle.add(context.addEventListener(name, (event) => {
      const point = kind === 'leave' ? { x: -1, y: -1 } : { x: event.offsetX, y: event.offsetY };
      if (kind === 'move' || kind === 'leave') commands.run(HoverBaseNavigationCommand, point);
      if (pointer.handles(kind)) pointer.dispatchInput({
        kind, position: kind === 'move' ? pointer.position ?? point : point,
        button: event.button, clickCount: event.clickCount ?? event.detail, shiftKey: event.shiftKey,
        altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey,
      });
    }));
  }
}
