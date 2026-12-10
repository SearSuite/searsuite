import { DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { ConfigEngine } from '@searsuite/sear-assembly-config';
import { DocEditingStatePlugin, DocRuntimeExtensionRegistry, type DocPluginSetupRuntime } from '@searsuite/sear-assembly-doc';
import { PluginManager, SessionStateRegistry } from '@searsuite/sear-assembly-plugin';
import {
  DocNodeRegistry,
  RichTextBlockFlowRegistry,
  RichTextInlineStyleRegistry,
  RichTextLineBoxRegistry,
} from '@searsuite/sear-domain-doc';
import { type Container } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { ObservationRegistry } from '@searsuite/sear-foundation-subscription';

/** Creates the neutral setup surface shared by every document host. */
export function createDocPluginSetupRuntime(container: Container): DocPluginSetupRuntime {
  return {
    platform: container.resolve(Platform.symbol),
    config: container.resolve(ConfigEngine.symbol),
    queries: container.resolve(DocQueryRegistry.symbol),
    observations: container.resolve(ObservationRegistry.symbol),
    session: container.resolve(SessionStateRegistry.symbol),
    extensions: container.resolve(DocRuntimeExtensionRegistry.symbol),
    plugins: container.resolve(PluginManager.symbol),
    document: {
      input: container.resolve(DocEditingStatePlugin.symbol),
      nodes: container.resolve(DocNodeRegistry.symbol),
      inlineStyles: container.resolve(RichTextInlineStyleRegistry.symbol),
      lineBoxes: container.resolve(RichTextLineBoxRegistry.symbol),
      blockFlows: container.resolve(RichTextBlockFlowRegistry.symbol),
    },
  };
}
