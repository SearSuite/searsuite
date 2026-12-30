import { isBaseTableOTOperation } from '@searsuite/sear-domain-ot';
import { BasePlugin } from '@searsuite/sear-assembly-base';
import { type BaseCommandBus } from '@searsuite/sear-assembly-commands';
import { PluginStateKernel } from '@searsuite/sear-assembly-editor-kernel';
import { type PluginManager } from '@searsuite/sear-assembly-plugin';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Publishes all Base business owners in one atomic state batch. */
export class BaseKernel extends PluginStateKernel<BasePlugin<unknown>> {
  public static readonly symbol = Symbol.for('BaseKernel');
  public constructor(plugins: PluginManager, commands: BaseCommandBus, platform: Platform, ownerToken: object) {
    super('Base', BasePlugin, plugins, commands, platform, ownerToken, (operation) =>
      isBaseTableOTOperation(operation) ? [operation.action] : [],
    );
  }
}
