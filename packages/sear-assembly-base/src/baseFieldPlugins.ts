import { builtinBaseFields, type BaseField, type BaseValue } from '@searsuite/sear-domain-base';
import { createFormulaError, FormulaErrorCode } from '@searsuite/sear-domain-formula-engine';
import { unixMillisToExcelSerial } from '@searsuite/sear-domain-format';
import { createBaseFieldPlugin } from './createBaseFieldPlugin';

/** Dates remain in their wire representation until the evaluator requests a scalar. */
function serial(_: BaseField, value: BaseValue): number {
  return unixMillisToExcelSerial(typeof value === 'string' ? Date.parse(value) : Number(value));
}

const fields = builtinBaseFields;

/** Stored fields use the same plugin contract as a host contribution. */
export const baseFieldPlugins = Object.freeze([
  createBaseFieldPlugin(fields.text),
  createBaseFieldPlugin(fields.number),
  createBaseFieldPlugin(fields.checkbox),
  createBaseFieldPlugin({ ...fields.date, toFormulaValue: serial }),
  createBaseFieldPlugin({ ...fields.dateTime, toFormulaValue: serial }),
  createBaseFieldPlugin({
    ...fields.singleSelect,
    toFormulaValue: (field, value) => field.options[String(value)].name,
  }),
  createBaseFieldPlugin({
    ...fields.multiSelect,
    toFormulaValue: (field, value) =>
      field.optionOrder
        .filter((id) => Array.isArray(value) && value.includes(id))
        .map((id) => field.options[id].name)
        .join(', '),
  }),
  createBaseFieldPlugin({
    ...fields.relation,
    read: (_, cell) => cell.targets(),
    missingFormulaValue: () => createFormulaError(FormulaErrorCode.Value),
  }),
]);
