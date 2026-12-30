import { type QueryRegistry } from '@searsuite/sear-assembly-commands';
import {
  adoptCommittedPluginState,
  BusinessPlugin,
  type PluginImplementation,
  type PluginKey,
  type RuntimeCapabilityRegistry,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';

import { type OTOperation } from '@searsuite/sear-domain-ot';
import { TRANSACTION_ORIGIN_META_KEY, type Transaction, TransactionOrigin } from '@searsuite/sear-domain-transaction';
import { type Container } from '@searsuite/sear-foundation-di';
import { type Platform } from '@searsuite/sear-foundation-platform';
import type { EventObservationDefinition, ObservationRegistry, StateObservationDefinition } from '@searsuite/sear-foundation-subscription';

import type { OwnerPublication } from './PluginStateKernel';

/** A committed document owner's change in the editor's ordered publication stream. */
export interface EditorDocumentChange<Operation extends OTOperation> {
  /** Revision of the full atomic commit. */
  readonly revision: number;
  /** Identifies a local, remote or replayed edit. */
  readonly origin: TransactionOrigin;
  /** Operations accepted by the document owner in application order. */
  readonly operations: readonly Operation[];
}

/** Neutral services available to business features in both visual and Headless editors. */
export interface EditorPluginRuntime<Bus> {
  /** Typed dispatcher for commands supported by this editor. */
  readonly commands: Bus;
  /** Registers and reads named projections of committed state. */
  readonly queries: QueryRegistry;
  /** Registers snapshots and subscriptions for feature consumers. */
  readonly observations: ObservationRegistry;
  /** Exposes optional capabilities without requiring a dependency on their concrete providers. */
  readonly extensions: RuntimeCapabilityRegistry;
  /** Host services shared by this editor’s business plugins. */
  readonly platform: Platform;
  /** Captures and restores local state separately from persisted document content. */
  readonly session: SessionStateRegistry;
  /** Commits an owner-targeted transaction or an atomic batch from a typed command. */
  commit(transaction: Transaction<OTOperation> | readonly Transaction<OTOperation>[]): void;
  /** Observes publications affecting one state owner, with detached transaction payloads. */
  subscribeOwner(key: PluginKey, listener: (publication: OwnerPublication) => void): () => void;
}

/** Dependencies available while registering business plugin services. */
export interface EditorPluginServices {
  /** The editor-local container in which constructors and their dependencies are bound. */
  readonly container: Container;
}

/** Context passed to a business feature during setup and lifecycle callbacks. */
export interface EditorPluginContext<Runtime> extends EditorPluginServices {
  /** Capabilities provided by the current editor family. */
  readonly runtime: Runtime;
}

/** Shared business state owner. Rendering and native input belong to independent views. */
export abstract class EditorPlugin<State, Bus, Runtime extends EditorPluginRuntime<Bus>>
  extends BusinessPlugin<State, EditorPluginContext<Runtime>, EditorPluginContext<Runtime>>
{
  /** Reduces an owner transaction using the open OT operation contract. */
  public abstract override apply(state: State, transaction: Transaction<OTOperation>): State | null;
  public override onTransactionCommitted?(
    transaction: Transaction<OTOperation>,
    batch?: readonly Transaction<OTOperation>[],
  ): void;

  public registerState() {
    return { key: this.key, state: this.getState() };
  }

  /** Publish a detached document snapshot and incremental changes for this owner. */
  protected registerDocumentObservations<Document, Operation extends OTOperation>(
    observations: ObservationRegistry,
    runtime: Pick<Runtime, 'subscribeOwner'>,
    document: StateObservationDefinition<Document>,
    changes: EventObservationDefinition<EditorDocumentChange<Operation>>,
    getSnapshot: () => Document,
  ): void {
    observations.register(document, {
      getSnapshot,
      subscribe: (listener) => runtime.subscribeOwner(this.key, () => listener(getSnapshot())),
    });
    observations.register(changes, {
      subscribe: (listener) => runtime.subscribeOwner(this.key, ({ revision, transactions }) => {
        for (const transaction of transactions) {
          if (transaction.pluginKey.key !== this.key.key) continue;
          listener({
            revision,
            origin: transaction.getMeta<TransactionOrigin>(TRANSACTION_ORIGIN_META_KEY) ?? TransactionOrigin.Local,
            operations: transaction.operations as Operation[],
          });
        }
      }),
    });
  }

  /** Detaches and protects an owner value before publication. Collection owners may provide their own implementation. */
  public prepareCommittedState(state: State): State {
    this.lockCommittedState?.(state);
    return adoptCommittedPluginState(state);
  }
}

/** A business owner constructor identified by its editor-local DI token. */
export type EditorPluginImplementation<Owner> = PluginImplementation<Owner>;
