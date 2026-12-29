import type { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { PlatformEventName, type Platform } from '@searsuite/sear-foundation-platform';
import type { RenderContext } from '@searsuite/sear-render-context';
import type { BaseBookEditor } from './BaseBookEditor';
import { line } from './runtimePlugin/navigation/BaseBookNavigationLayout';
import {
  HoverBaseNavigationCommand,
  ClickBaseNavigationCommand,
  ReadBaseViewportQuery,
  ResizeBaseViewportCommand,
  ScrollBaseNavigationCommand,
} from './BaseBookViewCommands';

interface WheelInput {
  readonly clientX: number;
  readonly clientY: number;
  readonly deltaY: number;
  readonly ctrlKey?: boolean;
  readonly deltaMode?: number;
  preventDefault?(): void;
  stopPropagation?(): void;
}

/** Converts host events to logical presentation commands and owns every listener disposer. */
export function bindBaseBookInput(
  { commands, queries }: BaseBookEditor,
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
    platform.addEventListener(
      root,
      PlatformEventName.Wheel,
      (event) => {
        const e = event as WheelInput;
        if (!e || e.ctrlKey || !Number.isFinite(e.deltaY)) return;
        const offset = platform.readViewOffset(root);
        const { navigationWidth, height } = queries.run(ReadBaseViewportQuery, undefined);
        const x = e.clientX - offset.x,
          y = e.clientY - offset.y;
        if (!(x >= 0 && x < navigationWidth && y >= 0 && y < height)) return;
        const scale = e.deltaMode === 1 ? line : e.deltaMode === 2 ? height : 1;
        if (commands.run(ScrollBaseNavigationCommand, e.deltaY * scale).result) {
          e.preventDefault?.();
          e.stopPropagation?.();
        }
      },
      { capture: true },
    ),
  );
  lifecycle.add(
    platform.observeResize(root, (size) => {
      if (size.width > 0 && size.height > 0)
        commands.run(ResizeBaseViewportCommand, { ...size, rasterScale: context.getRasterScale() });
    }),
  );
}
