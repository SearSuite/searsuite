import { PluginKey, PresentationPlugin, PresentationContributions, type PresentationContribution } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

type Messages = Readonly<Record<string, string>>;

/** A UI feature contributes messages by language. A host may select the display locale separately. */
export interface I18nContribution extends PresentationContribution {
  /** Preferred locale for presentation labels contributed by this editor or host. */
  readonly locale?: string;
  /** Message catalogs indexed first by locale and then by feature message key. */
  readonly messages?: Readonly<Record<string, Messages>>;
}

/** Presentation strings only. Formula interpretation and number formats remain business settings. */
@Injectable()
export class I18nPlugin extends PresentationPlugin {
  /** DI token for the editor-local I18nPlugin. */
  public static readonly symbol = Symbol.for('I18nPlugin');
  readonly #entries = new PresentationContributions<I18nContribution>();

  /** Create a display-language registry local to this presentation. */
  public constructor() {
    super(new PluginKey('I18nPlugin'));
  }

  protected onInitialize(): () => void {
    return () => this.#entries.clear();
  }

  /** Restricts registration to assembly, authorized commands and teardown. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#entries.enforceRegistrationBoundary(assertWrite);
  }

  /** Contributes translations, a preferred locale, or both, for this editor only. */
  public register(entry: I18nContribution): () => void {
    if (this.disposed) throw new SearError('UI language plugin has been disposed.');
    if (entry.locale !== undefined && !entry.locale.trim()) throw new SearError('A UI locale must not be empty.');
    const messages = Object.fromEntries(Object.entries(entry.messages ?? {}).map(([locale, values]) =>
      [locale.toLowerCase(), Object.freeze({ ...values })],
    ));
    return this.#entries.register({ ...entry, messages: Object.freeze(messages) });
  }

  /** Language tag selected by the highest-priority host contribution. */
  public get locale(): string {
    return this.#entries.ordered.find((entry) => entry.locale !== undefined)?.locale ?? 'en';
  }

  /** Resolves exact tag, parent languages and English in that order. Parameters are plain text. */
  public text(name: string, values?: Readonly<Record<string, number | string>>): string {
    let locale = this.locale.toLowerCase();
    while (locale) {
      for (const entry of this.#entries.ordered) {
        const messages = entry.messages?.[locale];
        if (!messages || !Object.prototype.hasOwnProperty.call(messages, name)) continue;
        const message = messages[name];
        if (!values) return message;
        return message.replace(/\{(\w+)\}/g, (placeholder, key: string) =>
          Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : placeholder,
        );
      }
      const separator = locale.lastIndexOf('-');
      locale = separator > 0 ? locale.slice(0, separator) : locale === 'en' ? '' : 'en';
    }
    throw new SearError('Unregistered UI message.', { name });
  }
}
