import { PluginKey, PresentationPlugin, PresentationContributions, type PresentationContribution } from '@searsuite/sear-assembly-plugin';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

/** A feature's visual defaults or a higher-priority host palette. */
export interface ThemeContribution extends PresentationContribution {
  /** Map semantic token names to host paint values. */
  readonly tokens: Readonly<Record<string, string>>;
}

/** Resolves semantic paint tokens within one editor, independently of persisted document styles. */
@Injectable()
export class ThemePlugin extends PresentationPlugin {
  /** DI token for the editor-local ThemePlugin. */
  public static readonly symbol = Symbol.for('ThemePlugin');
  readonly #entries = new PresentationContributions<ThemeContribution>();

  /** Create the presentation's independent registry of paint token overrides. */
  public constructor() {
    super(new PluginKey('ThemePlugin'));
  }

  protected onInitialize(): () => void {
    return () => this.#entries.clear();
  }

  /** Restricts registration to assembly, authorized commands and teardown. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#entries.enforceRegistrationBoundary(assertWrite);
  }

  /** Takes an immutable copy. Releasing an override reveals the next matching token. */
  public register(entry: ThemeContribution): () => void {
    if (this.disposed) throw new SearError('Theme plugin has been disposed.');
    return this.#entries.register({ ...entry, tokens: Object.freeze({ ...entry.tokens }) });
  }

  /** Resolves a token by priority, independently of the order in which features were assembled. */
  public token(name: string): string {
    for (const { tokens } of this.#entries.ordered) {
      if (Object.prototype.hasOwnProperty.call(tokens, name)) return tokens[name];
    }
    throw new SearError('Unregistered theme token.', { name });
  }
}
