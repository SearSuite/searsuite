import type { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { PlatformEventName, type Platform } from '@searsuite/sear-foundation-platform';
import type { RenderContext } from '@searsuite/sear-render-context';
import type { BaseBookEditor } from './BaseBookEditor';
import {
  HoverBaseNavigationCommand,
  ClickBaseNavigationCommand,
  ResizeBaseViewportCommand,
} from './BaseBookViewCommands';

/** Converts host events to logical presentation commands and owns every listener disposer. */
export function bindBaseBookInput(
  { commands }: BaseBookEditor,
  context: RenderContext,
  platform: Platform,
  lifecycle: EditorLifecycleStack,
): void {
  const root = context.getRoot();
  lifecycle.add(
    context.addEventListener(PlatformEventName.Click, ({ button, offsetX, offsetY }) => {
      if (!button) commands.run(ClickBaseNavigationCommand, { x: offsetX, y: offsetY });
    }),
  );
  lifecycle.add(
    context.addEventListener(PlatformEventName.MouseMove, ({ offsetX, offsetY }) => {
      commands.run(HoverBaseNavigationCommand, { x: offsetX, y: offsetY });
    }),
  );
  lifecycle.add(
    context.addEventListener(PlatformEventName.MouseLeave, () => {
      commands.run(HoverBaseNavigationCommand, { x: -1, y: -1 });
    }),
  );
  lifecycle.add(
    platform.observeResize(root, (size) => {
      if (size.width > 0 && size.height > 0)
        commands.run(ResizeBaseViewportCommand, { ...size, rasterScale: context.getRasterScale() });
    }),
  );
}
