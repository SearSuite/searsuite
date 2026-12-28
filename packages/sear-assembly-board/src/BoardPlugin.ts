import type { BoardCommandBus } from '@searsuite/sear-assembly-commands';
import {
  EditorPlugin,
  type EditorPluginRuntime,
  type EditorPluginContext,
  type EditorPluginImplementation,
} from '@searsuite/sear-assembly-editor-kernel';
import type { BoardResourceReader } from '@searsuite/sear-domain-board';
export type {
  OwnerPublication as BoardOwnerPublication,
  EditorPluginServices as BoardPluginServiceContext,
} from '@searsuite/sear-assembly-editor-kernel';
export interface BoardPluginRuntime extends EditorPluginRuntime<BoardCommandBus> {
  readonly resourceReader?: BoardResourceReader;
}
export type BoardPluginRuntimeContext = EditorPluginContext<BoardPluginRuntime>;
/** Platform-neutral feature with editor-scoped command and lifecycle services. */
export abstract class BoardPlugin<State> extends EditorPlugin<State, BoardCommandBus, BoardPluginRuntime> {}
export type BoardPluginImplementation<T extends BoardPlugin<unknown> = BoardPlugin<unknown>> =
  EditorPluginImplementation<T>;
