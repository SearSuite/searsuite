import type { BaseCommandBus } from '@searsuite/sear-assembly-commands';
import {
  EditorPlugin,
  type EditorPluginRuntime,
  type EditorPluginContext,
  type EditorPluginImplementation,
} from '@searsuite/sear-assembly-editor-kernel';

export type {
  OwnerPublication as BaseOwnerPublication,
  EditorPluginServices as BasePluginServiceContext,
} from '@searsuite/sear-assembly-editor-kernel';
/** Editor services available to Base plugins during initialization. */
export type BasePluginRuntime = EditorPluginRuntime<BaseCommandBus>;
/** Scoped runtime access supplied to a Base plugin. */
export type BasePluginRuntimeContext = EditorPluginContext<BasePluginRuntime>;
/** Platform-neutral feature with editor-scoped command and lifecycle services. */
export abstract class BasePlugin<State> extends EditorPlugin<State, BaseCommandBus, BasePluginRuntime> {}
/** Constructor registered to contribute a feature to one book. */
export type BasePluginImplementation<T extends BasePlugin<unknown> = BasePlugin<unknown>> =
  EditorPluginImplementation<T>;
