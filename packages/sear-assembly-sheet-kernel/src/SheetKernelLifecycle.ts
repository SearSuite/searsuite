import {
  SheetCommandBus,
  SheetCommandEffectRegistry,
  SheetQueryRegistry,
  registerSheetPluginCommands,
  registerSheetPluginQueries,
} from '@searsuite/sear-assembly-commands';
import {
  type EditorLifecycleStack,
  type Plugin,
  SheetInteractionStore,
  SearContractViolationError,
} from '@searsuite/sear-assembly-plugin';
import { type Container } from '@searsuite/sear-foundation-di';
import { SheetKernel } from './SheetKernel';

/** Shared command and query contribution registration for all Sheet compositions. */
export function registerSheetKernelCommandContributions(
  plugins: readonly Plugin<unknown>[],
  commands: SheetCommandBus,
  queries: SheetQueryRegistry,
): void {
  registerSheetPluginCommands(plugins, commands);
  registerSheetPluginQueries(plugins, queries);
}

/** Shared command dispatch and interaction authority of a mounted Sheet kernel. */
export function bindSheetKernelDispatch(
  container: Container,
  kernel: SheetKernel,
  interactions: SheetInteractionStore,
): void {
  const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
  const effects = container.resolve<SheetCommandEffectRegistry>(SheetCommandEffectRegistry.symbol);
  SheetInteractionStore.prototype.enforceCommandBoundary.call(
    interactions,
    commands.isExecuting.bind(commands),
    commands.runWithoutMutationAuthority.bind(commands),
  );
  commands.bind({ executePipeline: kernel.executePipeline.bind(kernel), applyEffect: effects.dispatch.bind(effects) });
}

/** Shared write authority released only during the owning editor's teardown. */
export function createSheetKernelWriteAuthority(commands: SheetCommandBus, lifecycle: EditorLifecycleStack) {
  let tearingDown = false;
  const beginTeardown = () => {
    tearingDown = true;
  };
  lifecycle.add(beginTeardown);
  return {
    beginTeardown,
    assertWrite: (): void => {
      if (!tearingDown && !commands.isExecuting())
        throw new SearContractViolationError('Sheet extensions must change through editor.commands.run(...).');
    },
  };
}

/** Common Sheet kernel activation and owned destruction, with host-specific contributions supplied by callers. */
export function createSheetKernelLifecycle(
  container: Container,
  lifecycle: EditorLifecycleStack,
  extra: {
    readonly afterCommands?: () => void;
    readonly afterQueries?: () => void;
  } = {},
) {
  const kernel = container.resolve<SheetKernel>(SheetKernel.symbol);
  const commands = container.resolve<SheetCommandBus>(SheetCommandBus.symbol);
  const queries = container.resolve<SheetQueryRegistry>(SheetQueryRegistry.symbol);
  const effects = container.resolve<SheetCommandEffectRegistry>(SheetCommandEffectRegistry.symbol);
  const token = {};
  kernel.enforceCommandBoundary(commands.isExecuting.bind(commands), commands.runWithoutMutationAuthority.bind(commands));
  lifecycle.add(() => kernel.destroy(token));
  lifecycle.add(() => commands.destroy());
  extra.afterCommands?.();
  lifecycle.add(() => queries.destroy());
  extra.afterQueries?.();
  lifecycle.add(() => effects.destroy());
  let initialized = false;
  let started = false;
  let sealed = false;
  return {
    kernel,
    commands,
    queries,
    initialize(prepare: () => void, after?: () => void): void {
      if (initialized) return;
      initialized = true;
      prepare();
      kernel.initialize();
      after?.();
    },
    start(after?: () => void): void {
      if (started) return;
      started = true;
      kernel.start();
      after?.();
    },
    seal(): void {
      if (sealed) return;
      sealed = true;
      kernel.enforceTeardownBoundary(token);
    },
  };
}
