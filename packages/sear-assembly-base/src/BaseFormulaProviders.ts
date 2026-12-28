import { FormulaProviderEntries } from '@searsuite/sear-domain-formula-engine';
import { Injectable } from '@searsuite/sear-foundation-di';
import type { BaseCellAddress } from './BaseCommands';
import type { BaseFormulaResult } from './BaseFormulaService';

/** Ordered result overrides use stable Base addresses. Undefined delegates to the next provider. */
@Injectable()
export class BaseFormulaProviders extends FormulaProviderEntries<
  (address: Readonly<BaseCellAddress>) => BaseFormulaResult | undefined
> {
  public static readonly symbol = Symbol.for('BaseFormulaProviders');
}
