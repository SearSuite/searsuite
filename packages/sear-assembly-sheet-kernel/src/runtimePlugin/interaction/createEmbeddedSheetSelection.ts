import { SheetCommandBus, SheetQueryRegistry } from '@searsuite/sear-assembly-commands';
import { type ConfigEngine } from '@searsuite/sear-assembly-config';
import {
  PipelineStepExecutorRegistry,
  PluginManager,
  SheetInteractionReducerRegistry,
  SheetInteractionStore,
} from '@searsuite/sear-assembly-plugin';
import { type SheetDataEngine } from '@searsuite/sear-domain-sheet';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { type Point } from '@searsuite/sear-foundation-rect';
import { type CellMergeMatrix } from '@searsuite/sear-plugin-cell-merge';
import {
  GetActiveCell,
  GetSelection,
  SelectRangeCommand,
  SheetSelectionPlugin,
  SheetSelectionSource,
} from '@searsuite/sear-plugin-selection';
import { SheetKernel } from '../../SheetKernel';
import { SheetOwnerLifecycle } from '../../SheetOwnerLifecycle';

/** Composes a Sheet kernel whose only transaction owner is the local selection. */
export function createEmbeddedSheetSelection(
  data: SheetDataEngine,
  config: ConfigEngine,
  merges: CellMergeMatrix,
  platform: Platform,
) {
  const plugins = new PluginManager(platform);
  const queries = new SheetQueryRegistry();
  const commands = new SheetCommandBus(platform);
  const reducers = new SheetInteractionReducerRegistry();
  const interactions = new SheetInteractionStore(reducers, platform);
  const selection = new SheetSelectionPlugin({
    data,
    queries,
    merges: { isMergedCell: (row, column) => merges.findRange(row, column) },
    interactionReducers: reducers,
    platform,
  });
  plugins.registerPlugin(selection);
  const kernel = new SheetKernel(
    plugins,
    data,
    config,
    interactions,
    new PipelineStepExecutorRegistry(),
    platform,
    new SheetOwnerLifecycle(),
  );
  selection.registerCommands(commands);
  selection.registerQueries(queries);
  const isExecuting = commands.isExecuting.bind(commands);
  commands.bind({ executePipeline: (pipeline) => kernel.executePipeline(pipeline), applyEffect: () => {} });
  kernel.enforceCommandBoundary(isExecuting);
  interactions.enforceCommandBoundary(isExecuting, commands.runWithoutMutationAuthority.bind(commands));
  kernel.initialize();

  return {
    select(anchor: Point, focus: Point): void {
      commands.run(SelectRangeCommand, { anchor, focus, source: SheetSelectionSource.Pointer });
    },
    readRange: () => queries.run(GetSelection, undefined),
    readActiveCell: () => queries.run(GetActiveCell, undefined),
    dispose(): void {
      commands.destroy();
      queries.destroy();
      kernel.destroy();
    },
  };
}
