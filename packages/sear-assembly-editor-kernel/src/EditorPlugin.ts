import { type QueryRegistry } from '@searsuite/sear-assembly-commands';
import {
  adoptCommittedPluginState,
  Plugin,
  type PluginExtension,
  type PluginKey,
  type RuntimeCapabilityRegistry,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';

import { type OTOperation } from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { type Container } from '@searsuite/sear-foundation-di';
import { type Platform } from '@searsuite/sear-foundation-platform';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';

import type { OwnerPublication } from './PluginStateKernel';
/** Neutral services available to business features in both visual and Headless editors. */
export interface EditorPluginRuntime<Bus> {
  readonly commands: Bus;
  readonly queries: QueryRegistry;
  readonly observations: ObservationRegistry;
  readonly extensions: RuntimeCapabilityRegistry;
  readonly platform: Platform;
  readonly session: SessionStateRegistry;
  /** Commits an owner-targeted transaction or an atomic batch from a typed command. */
  commit(transaction: Transaction<OTOperation> | readonly Transaction<OTOperation>[]): void;
  /** Observes publications affecting one state owner, with detached transaction payloads. */
  subscribeOwner(key: PluginKey, listener: (publication: OwnerPublication) => void): () => void;
}

export interface EditorPluginServices {
  readonly container: Container;
}

export interface EditorPluginContext<Runtime> extends EditorPluginServices {
  readonly runtime: Runtime;
}

/** Shared business state owner. Rendering and native input belong to independent views. */
export abstract class EditorPlugin<State, Bus, Runtime>
  extends Plugin<State>
  implements PluginExtension<Bus, ObservationRegistry, SessionStateRegistry, RuntimeCapabilityRegistry, QueryRegistry>
{
  public static registerServices?(context: EditorPluginServices): void;
  public registerCommands?(commands: Bus): void;
  public registerQueries?(queries: QueryRegistry): void;
  public registerObservations?(observations: ObservationRegistry): void;
  public registerSessionState?(registry: SessionStateRegistry): void;
  public registerCapabilities?(registry: RuntimeCapabilityRegistry): void;
  public configure?(context: EditorPluginContext<Runtime>): void;
  public initialize?(context: EditorPluginContext<Runtime>): void;
  public start?(context: EditorPluginContext<Runtime>): void;
  public onEditorDestroy?(context: EditorPluginContext<Runtime>): void;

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

export interface EditorPluginImplementation<Owner> {
  new (...args: never[]): Owner;
  readonly symbol: symbol;
  registerServices?(context: EditorPluginServices): void;
}
