import { type PluginDocumentStateContribution, PluginKey } from '@searsuite/sear-assembly-plugin';
import { validateBaseSnapshot, type BaseSnapshot } from '@searsuite/sear-domain-base';
import {
  OTClone,
  BaseTableOT,
  BaseTableTransactionOT,
  BaseTableTransactionOTRelation,
  isBaseTableOTOperation,
  type OTOperation,
} from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { SearError } from '@searsuite/sear-foundation-error';
import { type QueryRegistry } from '@searsuite/sear-assembly-commands';
import { BaseFormulaService } from './BaseFormulaService';
import { registerBaseDocumentQueries } from './registerBaseDocumentQueries';
import { BasePlugin, type BasePluginRuntimeContext } from './BasePlugin';
import { registerBaseDocumentContributions } from './registerBaseDocumentContributions';

/** Owns durable Base tables and relationships and their versioned transaction algebra. */
export class BaseDocumentPlugin extends BasePlugin<BaseSnapshot> {
  public static readonly symbol = Symbol.for('BaseDocumentPlugin');
  public override readonly transactionOT = {
    ownerId: 'base.document',
    collaborative: true,
    definition: BaseTableTransactionOT,
    relations: [BaseTableTransactionOTRelation],
  };

  public override readonly documentState: PluginDocumentStateContribution<BaseSnapshot, { base: BaseSnapshot }> = {
    key: 'base.document',
    capture: (state) => ({ base: OTClone(state) }),
    codec: {
      key: 'base.document',
      serialize: (state) => (state.base === undefined ? undefined : OTClone(state.base)),
      deserialize: (payload) => {
        validateBaseSnapshot(payload as BaseSnapshot);
        return { base: OTClone(payload as BaseSnapshot) };
      },
    },
  };
  #runtime!: BasePluginRuntimeContext['runtime'];
  #formulas!: BaseFormulaService;
  public constructor(state: BaseSnapshot) {
    validateBaseSnapshot(state);
    super({ key: new PluginKey('BaseDocument'), state: OTClone(state) });
  }

  public configure({ runtime, container }: BasePluginRuntimeContext): void {
    this.#runtime = runtime;
    this.#formulas = container.resolve<BaseFormulaService>(BaseFormulaService.symbol);
    this.#formulas.mount(this.getState(), runtime);
    registerBaseDocumentContributions(this, runtime);
  }

  public sealRuntimeWrites(): void {
    this.#formulas.seal(this.#runtime);
  }
  public onEditorDestroy(): void {
    this.#formulas?.destroy();
  }
  public override onTransactionCommitted(transaction: Transaction<OTOperation>): void {
    if (transaction.pluginKey.key === this.key.key)
      this.#formulas.publish(this.getState(), transaction.operations.filter(isBaseTableOTOperation));
  }

  public registerQueries(queries: QueryRegistry): void {
    registerBaseDocumentQueries(this, queries, this.#formulas);
  }

  /** Reduces an owner-targeted transaction against detached prospective state. */
  public apply(snapshot: BaseSnapshot, transaction: Transaction<OTOperation>): BaseSnapshot | null {
    if (transaction.pluginKey.key !== this.key.key) return null;
    if (!transaction.operations.every(isBaseTableOTOperation)) throw new SearError('Invalid Base OT operation.');
    if (!transaction.operations.length) return null;
    return BaseTableOT.apply(snapshot, transaction.operations);
  }
}
