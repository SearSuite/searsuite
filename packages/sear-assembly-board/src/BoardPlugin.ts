import { type BoardCommandBus, type QueryRegistry } from '@searsuite/sear-assembly-commands';
import {
  adoptCommittedPluginState,
  Plugin,
  type PluginExtension,
  type PluginKey,
  type RuntimeCapabilityRegistry,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import { type BoardResourceReader } from '@searsuite/sear-domain-board';
import { type OTOperation } from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { type Container } from '@searsuite/sear-foundation-di';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';

/** A detached owner-specific publication, delivered only after a successful commit. */
export interface BoardOwnerPublication {
  readonly revision: number;
  readonly transactions: readonly Transaction<OTOperation>[];
}

/** Neutral services available to Board features in both visual and Headless editors. */
export interface BoardPluginRuntime {
  readonly commands: BoardCommandBus;
  readonly queries: QueryRegistry;
  readonly observations: ObservationRegistry;
  readonly extensions: RuntimeCapabilityRegistry;
  readonly platform: Platform;
  readonly session: SessionStateRegistry;
  readonly resourceReader?: BoardResourceReader;
  /** Commits an owner-targeted transaction or an atomic batch from a typed command. */
  commit(transaction: Transaction<OTOperation> | readonly Transaction<OTOperation>[]): void;
  /** Observes publications affecting one state owner, with detached transaction payloads. */
  subscribeOwner(key: PluginKey, listener: (publication: BoardOwnerPublication) => void): () => void;
}

export interface BoardPluginServiceContext {
  readonly container: Container;
}

export interface BoardPluginRuntimeContext extends BoardPluginServiceContext {
  readonly runtime: BoardPluginRuntime;
}

/** Business feature base for Board. Rendering and native input belong to independent views. */
export abstract class BoardPlugin<State>
  extends Plugin<State>
  implements
    PluginExtension<
      BoardCommandBus,
      ObservationRegistry,
      SessionStateRegistry,
      RuntimeCapabilityRegistry,
      QueryRegistry
    >
{
  public static registerServices?(context: BoardPluginServiceContext): void;
  public registerCommands?(commands: BoardCommandBus): void;
  public registerQueries?(queries: QueryRegistry): void;
  public registerObservations?(observations: ObservationRegistry): void;
  public registerSessionState?(registry: SessionStateRegistry): void;
  public registerCapabilities?(registry: RuntimeCapabilityRegistry): void;
  public configure?(context: BoardPluginRuntimeContext): void;
  public initialize?(context: BoardPluginRuntimeContext): void;
  public start?(context: BoardPluginRuntimeContext): void;
  public onEditorDestroy?(context: BoardPluginRuntimeContext): void;

  /** Reduces an owner transaction using the open OT operation contract. */
  public abstract override apply(state: State, transaction: Transaction<OTOperation>): State | null;
  public override onTransactionCommitted?(
    transaction: Transaction<OTOperation>,
    batch?: readonly Transaction<OTOperation>[],
  ): void;

  public registerState() {
    return { key: this.key, state: this.getState() };
  }

  /** Detaches and protects an owner value before publication. Collection owners may provide their own implementation. */
  public prepareCommittedState(state: State): State {
    this.lockCommittedState?.(state);
    return adoptCommittedPluginState(state);
  }
}

/** Injectable Board business feature selected by the composition root. */
export interface BoardPluginImplementation<T extends BoardPlugin<unknown> = BoardPlugin<unknown>> {
  new (...args: never[]): T;
  readonly symbol: symbol;
  registerServices?(context: BoardPluginServiceContext): void;
}
