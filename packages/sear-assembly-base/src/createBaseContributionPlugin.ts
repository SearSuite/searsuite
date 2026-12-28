import { Injectable } from '@searsuite/sear-foundation-di';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { BasePlugin, type BasePluginImplementation, type BasePluginServiceContext } from './BasePlugin';

/** Define a stateless editor contribution with its own DI token and plugin identity. */
export function createBaseContributionPlugin(
  key: string,
  install: (context: BasePluginServiceContext) => void,
): BasePluginImplementation {
  @Injectable()
  class Contribution extends BasePlugin<null> {
    public static readonly symbol = Symbol(key);
    public static readonly registerServices = install;
    public constructor() {
      super({ key: new PluginKey(key), state: null });
    }
    public apply() {
      return null;
    }
  }
  return Contribution;
}
