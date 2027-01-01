import { assembleKernel } from '@searsuite/sear-assembly-plugin';
import { BaseFormulaPlugin } from './BaseFormulaPlugin';
import { Scope } from '@searsuite/sear-foundation-di';
import {
  type BusinessOptions,
  type BusinessEditor,
  prepareBusinessKernel,
} from '@searsuite/sear-assembly-editor-kernel';
import {
  BaseBookNavigationPlugin,
  BaseDocumentPlugin,
  BaseFieldRegistry,
  baseFieldPlugins,
  CaptureBaseSessionStateCommand,
  UndoBaseCommand,
  RedoBaseCommand,
  ReadBaseHistoryStatusQuery,
  BaseHistoryStatusObservation,
  type BasePlugin,
  type BasePluginRuntime,
} from '@searsuite/sear-assembly-base';
import { type BaseSnapshot } from '@searsuite/sear-domain-base';
import { BaseCommandBus } from '@searsuite/sear-assembly-commands';
import type { EditorLifecycleStack } from '@searsuite/sear-assembly-plugin';
import { type Container } from '@searsuite/sear-foundation-di';
import { BaseKernel } from './BaseKernel';

/** A single platform-independent business runtime for every table and view in a Base document. */
export type BaseBook = BusinessEditor<BaseCommandBus>;
/** Initial document and host services for an independent BaseBook. */
export interface BaseKernelConfiguration extends BusinessOptions<BaseCommandBus, BasePlugin<unknown>> {
  /** Versioned tables, records, views and links used to initialize the book. */
  readonly documentState: BaseSnapshot;
}

/** Shared business composition, with lifecycle phases also used by visual assemblies. */
export function prepareBaseKernel(
  container: Container,
  lifecycle: EditorLifecycleStack,
  options: BaseKernelConfiguration,
) {
  const { adapters, ...configuration } = options;
  const { platformInstance } = adapters;
  return prepareBusinessKernel<'base', BaseCommandBus, BasePluginRuntime, BasePlugin<unknown>, BaseKernel>(
    container,
    lifecycle,
    {
      ...configuration,
      plugins: [...baseFieldPlugins, BaseFormulaPlugin, BaseBookNavigationPlugin, ...(options.plugins ?? [])],
      adapters: {
        get platform() { return adapters.platform; },
        ...(platformInstance && { platformInstance }),
        registerEnvironment(environment) {
          adapters.registerEnvironment?.(environment);
          environment.register(BaseFieldRegistry.symbol, BaseFieldRegistry, Scope.Singleton);
        },
      },
    },
    {
      family: 'Base',
      Commands: BaseCommandBus,
      KernelType: BaseKernel,
      documentKey: BaseDocumentPlugin.symbol,
      createDocument: () =>
        new BaseDocumentPlugin(options.documentState, container.resolve<BaseFieldRegistry>(BaseFieldRegistry.symbol)),
      capture: CaptureBaseSessionStateCommand,
      history: {
        undo: UndoBaseCommand,
        redo: RedoBaseCommand,
        query: ReadBaseHistoryStatusQuery,
        observation: BaseHistoryStatusObservation,
      },
      extend: (runtime) => runtime,
    },
  );
}

/** Creates Base business state independently of all rendering and native input. */
export function createBaseBook(options: BaseKernelConfiguration): BaseBook {
  return assembleKernel(
    (container, lifecycle) => prepareBaseKernel(container, lifecycle, options),
    options.onCreated,
  );
}
