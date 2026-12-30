import {
  BasePlugin,
  BaseDocumentPlugin,
  BaseFieldRegistry,
  BaseFormulaService,
  type BasePluginRuntime,
  type BasePluginRuntimeContext,
  type BasePluginServiceContext,
} from '@searsuite/sear-assembly-base';
import { builtinBaseFields } from '@searsuite/sear-domain-base';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { isBaseTableOTOperation } from '@searsuite/sear-domain-ot';
import { Injectable, Inject } from '@searsuite/sear-foundation-di';
import { registerBaseFormulaServices } from './registerBaseFormulaServices';

/** Owns computed field registration and the lifetime of the editor-local projection. */
@Injectable()
export class BaseFormulaPlugin extends BasePlugin<null> {
  public static readonly symbol = Symbol.for('BaseFormulaPlugin');
  readonly #formulas: BaseFormulaService;
  readonly #document: BaseDocumentPlugin;
  #runtime!: BasePluginRuntime;
  #unsubscribe?: () => void;

  public static registerServices({ container }: BasePluginServiceContext): void {
    registerBaseFormulaServices(container);
    const formulas = container.resolve<BaseFormulaService>(BaseFormulaService.symbol);
    const fields = container.resolve<BaseFieldRegistry>(BaseFieldRegistry.symbol);
    fields.registerExpressionReader((cell) => formulas.read(cell.tableId, cell.recordId, cell.fieldId));
    fields.register({ ...builtinBaseFields.formula, expression: (field) => field.formula });
  }

  public constructor(
    @Inject(BaseDocumentPlugin.symbol) owner: BaseDocumentPlugin,
    @Inject(BaseFormulaService.symbol) formulas: BaseFormulaService,
  ) {
    super({ key: new PluginKey('BaseFormula'), state: null });
    this.#document = owner;
    this.#formulas = formulas;
  }

  public registerCommands(commands: BasePluginRuntime['commands']): void {
    this.#formulas.registerCommands(commands);
  }

  public initialize({ runtime }: BasePluginRuntimeContext): void {
    this.#runtime = runtime;
    this.#formulas.mount(this.#document.getState());
    this.#unsubscribe = runtime.subscribeOwner(this.#document.key, ({ transactions }) => {
      const operations = transactions.flatMap((transaction) => transaction.operations.filter(isBaseTableOTOperation));
      this.#formulas.publish(this.#document.getState(), operations);
    });
  }

  public sealRuntimeWrites(): void {
    this.#formulas.seal(this.#runtime);
  }
  public onEditorDestroy(): void {
    this.#unsubscribe?.();
    this.#formulas.destroy();
  }
  public apply() {
    return null;
  }
}
