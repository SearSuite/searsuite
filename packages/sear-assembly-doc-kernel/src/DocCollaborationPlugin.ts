import { DocCommandBus, defineDocCommand } from '@searsuite/sear-assembly-commands';
import { DocPlugin } from '@searsuite/sear-assembly-doc';
import {
  CollaborationPlugin,
  Pipeline,
  PluginKey,
  type CollaborationOwner,
  type EditorCollaborationChannel,
} from '@searsuite/sear-assembly-plugin';
import type { Transaction } from '@searsuite/sear-domain-transaction';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';

const ReceiveDocEditCommand = defineDocCommand<number>('doc.collaboration.receive');

/** A mounted Doc adapter only exists when the host supplies a collaboration channel. */
@Injectable()
export class DocCollaborationPlugin extends DocPlugin<null> {
  public static readonly symbol = Symbol.for('DocCollaborationPlugin');
  public static readonly channel = Symbol('DocCollaborationChannel');
  public readonly repaint = true;
  public readonly reflow = true;
  readonly #binding: CollaborationOwner;
  readonly #commands: DocCommandBus;

  public constructor(
    @Inject(CollaborationPlugin.symbol) collaboration: CollaborationPlugin,
    @Inject(DocCollaborationPlugin.channel) channel: EditorCollaborationChannel,
    @Inject(DocCommandBus.symbol) commands: DocCommandBus,
  ) {
    super({ key: new PluginKey('DocCollaboration'), state: null });
    this.#binding = collaboration.register(channel);
    this.#commands = commands;
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(ReceiveDocEditCommand, (delivery) => ({
      id: ReceiveDocEditCommand.id,
      execute: () => {
        const transaction = this.#binding.receive(delivery);
        const pipeline = new Pipeline(ReceiveDocEditCommand.id);
        if (transaction.operations.length) pipeline.addTransaction(ReceiveDocEditCommand.id, transaction as Transaction);
        return { pipeline };
      },
    }));
  }

  public start(): void {
    this.#binding.start((delivery) => this.#commands.run(ReceiveDocEditCommand, delivery));
  }

  public onEditorDestroy(): void {
    this.assertRuntimeWriteAllowed();
    this.#binding.dispose();
  }

  public registerState() {
    return { key: this.key, state: null, dataEngine: { enabled: false } };
  }

  public apply(): null {
    return null;
  }
}
