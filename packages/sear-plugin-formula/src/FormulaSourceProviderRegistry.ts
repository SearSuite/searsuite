import { Injectable } from '@searsuite/sear-foundation-di';
import { type IFormulaSourceProvider } from '@searsuite/sear-domain-formula-engine';
import { FormulaProviderEntries } from '@searsuite/sear-domain-formula-engine';

export interface FormulaSourceProviderRegistration {
  readonly provider: IFormulaSourceProvider;
  readonly priority?: number;
}

/** Editor-local ordered registry for formula source providers. */
@Injectable()
export class FormulaSourceProviderRegistry implements IFormulaSourceProvider {
  public static readonly symbol = Symbol.for('FormulaSourceProviderRegistry');

  readonly #providers = new FormulaProviderEntries<IFormulaSourceProvider>();

  public register(registration: FormulaSourceProviderRegistration): () => void {
    const provider = registration.provider;
    return this.#providers.register(
      Object.freeze({
        getFormulaSource: provider.getFormulaSource.bind(provider),
        ...(provider.isLocalSheetReference && {
          isLocalSheetReference: provider.isLocalSheetReference.bind(provider),
        }),
      }),
      registration.priority,
    );
  }

  public enforceCommandBoundary(isExecuting: () => boolean, remove: (id: number) => void): void {
    this.#providers.seal(isExecuting, remove);
    Object.preventExtensions(this);
  }

  public unregister(id: number): void {
    this.#providers.unregister(id);
  }

  public isLocalSheetReference(row: number, col: number, qualifier: string): boolean | undefined {
    return this.#providers.firstDefined((provider) => provider.isLocalSheetReference?.(row, col, qualifier));
  }

  public getFormulaSource(row: number, col: number): string | undefined {
    return this.#providers.firstDefined((provider) => provider.getFormulaSource(row, col));
  }
}
