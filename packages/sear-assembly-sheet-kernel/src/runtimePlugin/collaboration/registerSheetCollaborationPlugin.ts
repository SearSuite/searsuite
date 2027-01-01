import { CollaborationPlugin, registerPluginServices, type PluginManager } from '@searsuite/sear-assembly-plugin';
import { type Container, Scope } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import {
  CollabTransport,
  CollaborationChannel,
  CollaborationChannelBinding,
  SheetCollaborationPlugin,
} from '@searsuite/sear-plugin-collab';

import { type SheetRuntimeAdapters } from '../../SheetKernelContracts';

/** Registers sheet collaboration transport, channel binding, plugin, and lifecycle ownership. */
export function registerSheetCollaborationPlugin(
  container: Container,
  manager: PluginManager,
  adapters: SheetRuntimeAdapters,
): void {
  if (!container.hasBinding(CollaborationChannelBinding.symbol)) {
    if (!container.hasBinding(CollabTransport.symbol)) {
      const transport = adapters.collabTransport;
      if (!transport) return;
      container.register(CollabTransport.symbol, transport, Scope.Singleton);
    }
    container.registerInstance(CollaborationChannelBinding.symbol, {
      channel: new CollaborationChannel(
        container.resolve<CollabTransport>(CollabTransport.symbol),
        container.resolve<Platform>(Platform.symbol),
      ),
      owner: 'editor',
    });
  }
  registerPluginServices(container, [CollaborationPlugin, SheetCollaborationPlugin], 'Sheet');
  const collaboration = container.resolve<SheetCollaborationPlugin>(SheetCollaborationPlugin.symbol);
  manager.registerPlugin(collaboration);
}
