import { type Platform } from '@searsuite/sear-foundation-platform';
import { createCheckboxFormulaValueConverter } from '@searsuite/sear-plugin-checkbox';
import { CellFormulaValueConverterRegistry } from '@searsuite/sear-plugin-formula';

/** Composes the standard persisted Sheet cell converters for a workbook's detached sheets. */
export function createDefaultSheetFormulaValueConverters(platform?: Platform): CellFormulaValueConverterRegistry {
  const registry = new CellFormulaValueConverterRegistry(platform);
  registry.register(createCheckboxFormulaValueConverter());
  return registry;
}
