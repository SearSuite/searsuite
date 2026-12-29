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
  type RuntimeCapabilityRegistry,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { type BoardCommandBus, type QueryRegistry } from '@searsuite/sear-assembly-commands';
import { type KeyboardRouter } from '@searsuite/sear-render-input';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';

/** Presentation services without direct access to business transaction authority. */
export interface BoardViewRuntime
  extends Pick<BoardPluginRuntime, 'commands' | 'queries' | 'observations' | 'extensions' | 'platform' | 'session'> {
  readonly render: { readonly context: RenderContext };
  readonly renderOnly: boolean;
}

export interface BoardViewServiceContext {
  readonly container: Container;
}
export interface BoardViewSetupContext extends BoardViewServiceContext {
  readonly runtime: BoardViewRuntime;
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
  public static registerServices?(context: BoardViewServiceContext): void;
  /** Contributes resource presentations owned by this view. */
  public registerEmbeddedViews?(): readonly EmbeddedEditorViewFactory[];
  public configure?(context: BoardViewSetupContext): void;
  public registerCommands?(commands: BoardCommandBus): void;
  public registerQueries?(queries: QueryRegistry): void;
  public registerObservations?(observations: ObservationRegistry): void;
  public registerSessionState?(registry: SessionStateRegistry): void;
  public registerCapabilities?(registry: RuntimeCapabilityRegistry): void;
  /** Contributes keyboard intents using the host's existing key router. */
  public registerKeyboardHandlers?(router: KeyboardRouter): void | (() => void);
  public initialize?(context: BoardViewSetupContext): void;
  public start?(context: BoardViewSetupContext): void;
  public destroyView?(): void;
  public renderBackground?(frame: BoardViewFrame): readonly RenderNode<NodeProperties>[];
  public projectPlacement?(placement: BoardNode): PositionRectProps | undefined;
  public renderOverlay?(frame: BoardViewFrame): readonly RenderNode<NodeProperties>[];
}

export interface BoardViewImplementation<T extends BoardView = BoardView> {
  new (...args: never[]): T;
  readonly symbol: symbol;
  registerServices?(context: BoardViewServiceContext): void;
}
