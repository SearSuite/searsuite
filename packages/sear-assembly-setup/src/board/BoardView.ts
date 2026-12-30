import { type BoardNode } from '@searsuite/sear-domain-board';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type BoardPluginRuntime } from '@searsuite/sear-assembly-board';
import { type BoardPresentationExtension, type BoardViewFrame, SearCoreBoard } from '@searsuite/sear-assembly-core';
import { type Container } from '@searsuite/sear-foundation-di';
import { type EmbeddedEditorViewFactory, type RenderContext } from '@searsuite/sear-render-context';
import { ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import { type NodeProperties, type RenderNode } from '@searsuite/sear-render-node';
import {
  type PluginExtension,
  type PluginImplementation,
  type RuntimeCapabilityRegistry,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { type BoardCommandBus, type QueryRegistry } from '@searsuite/sear-assembly-commands';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';

/** Presentation services without direct access to business transaction authority. */
export interface BoardViewRuntime
  extends Pick<BoardPluginRuntime, 'commands' | 'queries' | 'observations' | 'extensions' | 'platform' | 'session'> {
  /** Rendering context used to measure and prepare the Board scene. */
  readonly render: { readonly context: RenderContext };
  /** Whether this mount omits interactive input handling. */
  readonly renderOnly: boolean;
}

/** Dependencies available before Board view implementations are constructed. */
export interface BoardViewServiceContext {
  /** Dependency container local to this Board presentation. */
  readonly container: Container;
}
/** Setup services available to a resolved Board view. */
export interface BoardViewSetupContext extends BoardViewServiceContext {
  /** Registered presentation services and public editor communication channels. */
  readonly runtime: BoardViewRuntime;
  /** Board facade supplied to the mounted view. */
  readonly core: SearCoreBoard;
}

/** DI-selected presentation feature for Board, using the shared view registry and lifecycle. */
export abstract class BoardView
  extends ViewExtensionBase<SearCoreBoard, NodeProperties>
  implements
    BoardPresentationExtension,
    PluginExtension<
      BoardCommandBus,
      ObservationRegistry,
      SessionStateRegistry,
      RuntimeCapabilityRegistry,
      QueryRegistry
    >
{
  /** Register dependencies before any Board view is resolved. */
  public static registerServices?(context: BoardViewServiceContext): void;
  /** Contributes resource presentations owned by this view. */
  public registerEmbeddedViews?(): readonly EmbeddedEditorViewFactory[];
  /** Prepare this view from its editor-local setup services. */
  public configure?(context: BoardViewSetupContext): void;
  public registerCommands?(commands: BoardCommandBus): void;
  /** Register read-only projections for public Board view queries. */
  public registerQueries?(queries: QueryRegistry): void;
  public registerObservations?(observations: ObservationRegistry): void;
  public registerSessionState?(registry: SessionStateRegistry): void;
  public registerCapabilities?(registry: RuntimeCapabilityRegistry): void;
  /** Initialize after all Board view contributions are registered. */
  public initialize?(context: BoardViewSetupContext): void;
  /** Start event processing after every participating view has initialized. */
  public start?(context: BoardViewSetupContext): void;
  public destroyView?(): void;
  public renderBackground?(frame: BoardViewFrame): readonly RenderNode<NodeProperties>[];
  public projectPlacement?(placement: BoardNode): PositionRectProps | undefined;
  public renderOverlay?(frame: BoardViewFrame): readonly RenderNode<NodeProperties>[];
}

/** DI constructor and service registration contract for a Board view. */
export type BoardViewImplementation<T extends BoardView = BoardView> = PluginImplementation<T>;
