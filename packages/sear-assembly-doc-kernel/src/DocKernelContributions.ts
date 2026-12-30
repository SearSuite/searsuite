import {
  DocRuntimeCapability,
  registerDocPluginBlockFlows,
  DocEditingTransactionMeta,
  registerDocPluginInlineStyles,
  registerDocPluginLineBoxes,
  DocPlugin,
  type DocPluginRuntime,
  type DocPluginSetupContext,
} from '@searsuite/sear-assembly-doc';
import { registerPluginContributions, EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { type Container } from '@searsuite/sear-foundation-di';
import { DocCommitObservation } from './DocCommitObservation';
import { registerDocConfigCommands } from './DocConfigCommands';
import { DocDocumentSessionCoordinator } from './DocDocumentSessionCoordinator';
import { registerDocInlineStyleObservation } from './DocInlineStyleObservations';
import { DocKernel } from './DocKernel';
import { registerDocSessionStateCommands } from './DocSessionStateCommands';
import { registerDocDocumentObservation } from './DocStateObservations';
import { registerDocStateQueries } from './DocStateQueries';
import { registerDocStateSnapshotCommands } from './DocStateSnapshotCommands';

/** Installs feature-owned contracts into one document business runtime. */
export function registerDocKernelContributions(inputContext: {
  readonly container: Container;
  readonly lifecycle: EditorLifecycleStack;
  readonly runtime: DocPluginRuntime;
  readonly plugins: readonly DocPlugin<unknown>[];
}): void {
  const { container, lifecycle, runtime, plugins } = inputContext;
  const { commands, queries, observations, session, extensions, platform, config } = runtime;
  const input = runtime.document.input;
  const kernel = container.resolve<DocKernel>(DocKernel.symbol);
  const document = container.resolve<DocDocumentSessionCoordinator>(DocDocumentSessionCoordinator.symbol);
  const manager = runtime.plugins;
  const { commands: _commands, ...setupRuntime } = runtime;
  const setupContext: DocPluginSetupContext = { container, runtime: setupRuntime };
  lifecycle.add(registerDocPluginInlineStyles(plugins, runtime.document.inlineStyles));
  lifecycle.add(registerDocPluginLineBoxes(plugins, runtime.document.lineBoxes));
  lifecycle.add(registerDocPluginBlockFlows(plugins, runtime.document.blockFlows));
  for (const plugin of plugins) plugin.configure?.(setupContext);
  registerPluginContributions(manager.getAllPlugins(), { commands, queries, observations, session, extensions }, {
    commandScope(plugin, register) {
      if (!(plugin instanceof DocPlugin)) return register();
      const impact = Object.freeze({ repaint: plugin.repaint, reflow: plugin.reflow });
      commands.withResultContribution((result) => {
        for (const step of result?.pipeline?.steps ?? [])
          step.transaction?.setMeta(DocEditingTransactionMeta.RenderImpact, impact);
      }, register);
    },
  });
  registerDocDocumentObservation(observations, document);
  registerDocInlineStyleObservation(observations, input, runtime.document.inlineStyles, queries);
  registerDocStateSnapshotCommands(commands, document);
  registerDocSessionStateCommands(commands, session);
  registerDocConfigCommands(commands, config);
  observations.register(DocCommitObservation, {
    getSnapshot: () => kernel.getCommitSnapshot(),
    subscribe: (listener) => kernel.subscribeCommits(listener),
  });
  registerDocStateQueries(queries, input, document);
  extensions.register(DocRuntimeCapability.Platform, platform);
  extensions.register(DocRuntimeCapability.Config, config);
  extensions.register(DocRuntimeCapability.Queries, queries);
  extensions.register(DocRuntimeCapability.Observations, observations);
  extensions.register(DocRuntimeCapability.Session, session);
  extensions.register(DocRuntimeCapability.Plugins, manager);
  extensions.register(DocRuntimeCapability.Document, runtime.document);
  extensions.register(DocRuntimeCapability.InlineStyles, runtime.document.inlineStyles);
  extensions.register(DocRuntimeCapability.LineBoxes, runtime.document.lineBoxes);
  extensions.register(DocRuntimeCapability.BlockFlows, runtime.document.blockFlows);
}
