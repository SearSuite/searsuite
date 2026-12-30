import type { ScopedCommandBus } from '@searsuite/sear-assembly-commands';
import type { CollaborationPlugin, EditorCollaborationChannel } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import type { EditorPluginRuntime } from './EditorPlugin';

/** Translate incoming channel tickets into scoped commands. */
export function createEditorCollaboration<S extends string>(
  plugin: CollaborationPlugin,
  channel: EditorCollaborationChannel,
  runtime: EditorPluginRuntime<ScopedCommandBus<S>>,
  family: string,
) {
  const binding = plugin.register(channel);
  const deliver = defineCommand<S, number, void>(family.toLowerCase() + '.collaboration.receive');
  return {
    registerCommands(commands: ScopedCommandBus<S>): void {
      commands.register(deliver, (id) => {
        const transaction = binding.receive(id);
        if (transaction.operations.length) runtime.commit(transaction);
      });
    },
    start(): void {
      binding.start((id) => runtime.commands.run(deliver, id));
    },
    onEditorDestroy: binding.dispose,
  };
}
