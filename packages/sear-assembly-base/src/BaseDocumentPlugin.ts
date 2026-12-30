import { type PluginDocumentStateContribution, PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  defaultBaseFields,
  type BaseFieldLookup,
  validateBaseSnapshot,
  type BaseSnapshot,
} from '@searsuite/sear-domain-base';
import {
  OTClone,
  BaseTableOT,
  BaseTableTransactionOT,
  createBaseTableTransactionOTRelation,
  isBaseTableOTOperation,
  type OTOperation,
} from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { SearError } from '@searsuite/sear-foundation-error';
import type { BaseCommandBus, QueryRegistry } from '@searsuite/sear-assembly-commands';
import type { ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { BaseFieldRegistry } from './BaseFieldRegistry';
import { registerBaseDocumentQueries } from './registerBaseDocumentQueries';
import { BasePlugin, type BasePluginRuntime, type BasePluginRuntimeContext } from './BasePlugin';
import { BaseDocumentObservation, BaseChangesObservation } from './BaseCommands';
import { registerBaseDocumentCommands } from './registerBaseDocumentCommands';

/** Owns durable Base tables and relationships and their versioned transaction algebra. */
export class BaseDocumentPlugin extends BasePlugin<BaseSnapshot> {
  public static readonly symbol = Symbol.for('BaseDocumentPlugin');
  public override readonly transactionOT;
  public override readonly documentState: PluginDocumentStateContribution<BaseSnapshot, { base: BaseSnapshot }> = {
    key: 'base.document',
    capture: (state) => ({ base: OTClone(state) }),
    codec: {
      key: 'base.document',
      serialize: (state) => (state.base === undefined ? undefined : OTClone(state.base)),
      deserialize: (payload) => {
        validateBaseSnapshot(payload as BaseSnapshot, this.fieldLookup);
        return { base: OTClone(payload as BaseSnapshot) };
      },
    },
  };
  public get fieldLookup(): BaseFieldLookup {
    return this.#fields?.lookup ?? defaultBaseFields;
  }
  readonly #fields: BaseFieldRegistry | undefined;
  #runtime!: BasePluginRuntime;
  public constructor(state: BaseSnapshot, fields?: BaseFieldRegistry) {
    fields?.seal();
    const lookup = fields?.lookup ?? defaultBaseFields;
    const initial = OTClone(state);
    validateBaseSnapshot(initial, lookup);
    super({ key: new PluginKey('BaseDocument'), state: initial });
    this.transactionOT = {
      ownerId: 'base.document',
      collaborative: true,
      definition: BaseTableTransactionOT,
      relations: [createBaseTableTransactionOTRelation(lookup)],
    };

    this.#fields = fields;
  }

  public configure({ runtime }: BasePluginRuntimeContext): void {
    this.#runtime = runtime;
  }

  public registerCommands(commands: BaseCommandBus): void {
    registerBaseDocumentCommands(this, commands, this.#runtime);
  }

  public registerQueries(queries: QueryRegistry): void {
    registerBaseDocumentQueries(this, queries, this.#fields);
  }

  public registerObservations(observations: ObservationRegistry): void {
    this.registerDocumentObservations(observations, this.#runtime, BaseDocumentObservation, BaseChangesObservation,
      () => OTClone(this.getState()));
  }

  /** Reduces an owner-targeted transaction against detached prospective state. */
  public apply(snapshot: BaseSnapshot, transaction: Transaction<OTOperation>): BaseSnapshot | null {
    if (transaction.pluginKey.key !== this.key.key) return null;
    if (!transaction.operations.every(isBaseTableOTOperation)) throw new SearError('Invalid Base OT operation.');
    if (!transaction.operations.length) return null;
    return BaseTableOT.apply(snapshot, transaction.operations, this.fieldLookup);
  }
}
