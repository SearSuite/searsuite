import { DocTransaction } from '@searsuite/sear-domain-commands';
import { PluginKey } from '@searsuite/sear-assembly-plugin';
import { buildInlineTextRangePatchPlan, readTextStyleAttrs, type RichTextInlineStyleContribution, type RichTextInlineStyleRegistry } from '@searsuite/sear-domain-doc';
import { SearError } from '@searsuite/sear-foundation-error';
import { DocPlugin, type DocPluginSetupContext, type DocPluginSetupRuntime } from '../plugin/DocPluginContracts';

/** Shared lifecycle helper for concrete inline style plugins. */
export abstract class InlineTextStylePluginBase extends DocPlugin<null> {
  readonly #contribution: RichTextInlineStyleContribution;

  #runtime: DocPluginSetupRuntime | null = null;

  protected constructor(key: PluginKey, contribution: RichTextInlineStyleContribution) {
    super({ key, state: null });
    this.#contribution = contribution;
  }

  public registerState() {
    return { key: this.key, state: null };
  }

  public apply(_state: null, _transaction: unknown): null {
    return null;
  }

  public configure(context: DocPluginSetupContext): void {
    this.#runtime = context.runtime;
  }

  public registerInlineStyles(registry: RichTextInlineStyleRegistry): void {
    registry.register(this.#contribution);
  }

  public onEditorDestroy(): void {
    this.#runtime = null;
  }

  protected requireRuntime(): DocPluginSetupRuntime {
    if (!this.#runtime) throw new SearError(`${this.key.key} is not configured.`);
    return this.#runtime;
  }
  /** Creates the common typed style mutation transaction. */
  protected createStyleTransaction(styleKey: string, value: unknown | null) {
    const runtime = this.requireRuntime();
    const mutation = runtime.document.inlineStyles.requireMutation(styleKey);
    return runtime.document.input.createTransaction(
      (transaction, currentState) => transaction.setInlineTextStyle(
        currentState.pendingDoc, currentState.docSelection, styleKey, value,
        (attrs) => mutation.apply({ attrs, value }),
      ), new DocTransaction(),
    );
  }
  /** Toggles a Boolean style across the current selection or insertion point. */
  protected toggleStyleTransaction(styleKey: string) {
    const runtime = this.requireRuntime();
    const state = runtime.document.input.getState();
    const patches = buildInlineTextRangePatchPlan(state.pendingDoc, state.docSelection, () => ({}));
    const insertion = runtime.document.input.readInsertionTextNode();
    const active = patches.length > 0
      ? patches.every((patch) => readTextStyleAttrs(patch.oldNode.attrs)[styleKey] === true)
      : insertion ? readTextStyleAttrs(insertion.attrs)[styleKey] === true : false;
    return this.createStyleTransaction(styleKey, active ? null : true);
  }
}
