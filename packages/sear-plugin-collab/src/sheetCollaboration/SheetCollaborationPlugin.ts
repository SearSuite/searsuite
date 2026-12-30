import { PluginKey, CollaborationPlugin, type CollaborationOwner } from '@searsuite/sear-assembly-plugin';
import {
  LocalActionCommand,
  TransactionPipelineCommand,
  SheetCommandBus,
  SheetPlugin,
} from '@searsuite/sear-assembly-commands';
import { Pipeline } from '@searsuite/sear-assembly-plugin';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';

import { CollaborationChannelBinding, type CollaborationChannel } from '../CollaborationChannel';
import { CollaborationStatusObservation } from '../CollaborationObservation';
import { type CollaborationConnectOptions, type CollaborationSession } from '../CollaborationSession';
import { type CollaborationStatus } from '../CollaborationStatus';
import {
  ApplyRemoteOperationsCommand,
  ApplySheetCollaborationEventCommand,
  ConnectSheetCollaborationCommand,
  DisconnectSheetCollaborationCommand,
} from '../SheetCollabCommands';

const pluginKey = new PluginKey('SheetCollaboration');

/** Thin Sheet bridge around the editor-independent collaboration engine. */
@Injectable()
export class SheetCollaborationPlugin extends SheetPlugin<null> implements CollaborationSession {
  readonly #channelBinding: CollaborationChannelBinding;
  readonly #binding: CollaborationOwner;
  readonly #commands: SheetCommandBus;

  public static readonly symbol = Symbol.for('SheetCollaborationPlugin');
  public readonly warnOnDuplicateDepth = false;

  #destroyed = false;

  public constructor(
    @Inject(CollaborationChannelBinding.symbol)
    channelBinding: CollaborationChannelBinding,
    @Inject(CollaborationPlugin.symbol) collaboration: CollaborationPlugin,
    @Inject(SheetCommandBus.symbol) commands: SheetCommandBus,
  ) {
    super({ key: pluginKey, state: null });
    this.#channelBinding = channelBinding;
    this.#binding = collaboration.register(channelBinding.channel);
    this.#commands = commands;
  }

  get #channel(): CollaborationChannel {
    return this.#channelBinding.channel;
  }

  public registerCommands(commands: SheetCommandBus): void {
    const bridge = this;
    commands.register(ConnectSheetCollaborationCommand, (input) => ({
      id: ConnectSheetCollaborationCommand.id,
      execute() {
        const result = {
          pipeline: new Pipeline(ConnectSheetCollaborationCommand.id),
          completion: Promise.resolve(),
        };
        result.pipeline.addLocalAction(ConnectSheetCollaborationCommand.id, () => {
          result.completion = bridge.connect(input);
        });
        return result;
      },
    }));
    commands.register(
      DisconnectSheetCollaborationCommand,
      () => new LocalActionCommand(DisconnectSheetCollaborationCommand.id, () => bridge.disconnect()),
    );
    commands.register(
      ApplySheetCollaborationEventCommand,
      (event) =>
        new LocalActionCommand(ApplySheetCollaborationEventCommand.id, () => bridge.#channel.applyExternalEvent(event)),
    );
    commands.register(ApplyRemoteOperationsCommand, function createApplyRemoteOperationsCommand(input) {
      const transaction = 'delivery' in input ? bridge.#binding.receive(input.delivery) : bridge.#binding.decode(input);
      return new TransactionPipelineCommand(ApplyRemoteOperationsCommand.id, transaction as Transaction);
    });
  }

  public registerObservations(observations: ObservationRegistry): void {
    observations.register(CollaborationStatusObservation, {
      getSnapshot: this.getStatus.bind(this),
      subscribe: (listener) => this.#channel.subscribeStatus(listener),
    });
  }

  public async connect(options: CollaborationConnectOptions): Promise<void> {
    await this.#channel.connect(options);
  }

  public disconnect(): void {
    this.#channel.disconnect();
  }

  public getStatus(): CollaborationStatus {
    return this.#channel.getStatus();
  }

  public start(): void {
    this.#binding.start((delivery) => this.#commands.run(ApplyRemoteOperationsCommand, { delivery }));
  }

  public onEditorDestroy(): void {
    this.assertRuntimeWriteAllowed();
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#binding.dispose();
    if (this.#channelBinding.owner === 'editor') this.#channel.destroy();
  }

  public apply(_state: null, _transaction: Transaction): null {
    return null;
  }

  public registerState() {
    return { key: this.key, state: null, dataEngine: { enabled: false } };
  }
}
