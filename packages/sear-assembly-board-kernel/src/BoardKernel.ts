import { BoardPlugin } from '@searsuite/sear-assembly-board';
import { type BoardCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginStateKernel } from '@searsuite/sear-assembly-editor-kernel';
import { type PluginManager } from '@searsuite/sear-assembly-plugin';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Publishes all Board business owners in one atomic state batch. */
export class BoardKernel extends PluginStateKernel<BoardPlugin<unknown>> {
  public static readonly symbol = Symbol.for('BoardKernel');
  public constructor(plugins: PluginManager, commands: BoardCommandBus, platform: Platform, ownerToken: object) {
    super('Board', BoardPlugin, plugins, commands, platform, ownerToken, (operation) =>
      Object.keys(operation).filter((key) => key !== 'p'),
    );
  }
}
