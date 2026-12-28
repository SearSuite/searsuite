import type { BaseField } from '@searsuite/sear-domain-base';
import { BaseFieldRegistry, type BaseFieldDefinition } from './BaseFieldRegistry';
import type { BasePluginImplementation } from './BasePlugin';
import { createBaseContributionPlugin } from './createBaseContributionPlugin';

/** Register one durable field during editor assembly, before document creation. */
export function createBaseFieldPlugin<K extends BaseField['type']>(
  definition: BaseFieldDefinition<K>,
): BasePluginImplementation {
  return createBaseContributionPlugin('BaseField.' + definition.type, ({ container }) => {
    container.resolve<BaseFieldRegistry>(BaseFieldRegistry.symbol).register(definition);
  });
}
