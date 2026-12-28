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
export type BasePluginRuntime = EditorPluginRuntime<BaseCommandBus>;
export type BasePluginRuntimeContext = EditorPluginContext<BasePluginRuntime>;
/** Platform-neutral feature with editor-scoped command and lifecycle services. */
export abstract class BasePlugin<State> extends EditorPlugin<State, BaseCommandBus, BasePluginRuntime> {}
export type BasePluginImplementation<T extends BasePlugin<unknown> = BasePlugin<unknown>> =
  EditorPluginImplementation<T>;
