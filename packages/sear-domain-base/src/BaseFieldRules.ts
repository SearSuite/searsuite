import { type BaseField, type BaseValue } from './index';
import { checkOrder, isBaseFormula, isBaseId } from './baseValidation';

/** The durable contract is independent of renderers, formula evaluators and editor containers. */
export interface BaseFieldRules<K extends BaseField['type'] = BaseField['type']> {
  readonly type: K;
  validate?(field: BaseField<K>): boolean;
  accepts?(field: BaseField<K>, value: BaseValue): boolean;
  hasOption?(field: BaseField<K>, id: string): boolean;
  /** Multi-choice storage uses one invertible OT toggle per option. */
  readonly multiOption?: boolean;
  target?(field: BaseField<K>): string;
}

export type BaseFieldLookup = (type: string) => BaseFieldRules | undefined;

function selections(field: BaseField<'singleSelect' | 'multiSelect'>): boolean {
  if (!field.options || typeof field.options !== 'object' || Array.isArray(field.options)) return false;
  checkOrder(field.optionOrder, field.options);
  return Object.values(field.options).every((option) => typeof option?.name === 'string');
}

function rule<K extends BaseField['type']>(definition: BaseFieldRules<K>): BaseFieldRules<K> {
  return Object.freeze(definition);
}

/** Pure built-in storage contracts are also available to standalone codecs without an editor. */
export const builtinBaseFields = Object.freeze({
  text: rule({ type: 'text', accepts: (_, value) => typeof value === 'string' }),
  checkbox: rule({ type: 'checkbox', accepts: (_, value) => typeof value === 'boolean' }),
  number: rule({ type: 'number', accepts: (_, value) => Number.isFinite(value) }),
  dateTime: rule({ type: 'dateTime', accepts: (_, value) => Number.isSafeInteger(value) }),
  date: rule({
    type: 'date',
    accepts: (_, value) =>
      typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
  }),
  singleSelect: rule({
    type: 'singleSelect',
    validate: selections,
    hasOption: (field, id) => Object.hasOwn(field.options, id),
    accepts: (field, value) => typeof value === 'string' && Object.hasOwn(field.options, value),
  }),
  multiSelect: rule({
    type: 'multiSelect',
    validate: selections,
    accepts: (field, value) =>
      Array.isArray(value) &&
      value.every((id, index) => Object.hasOwn(field.options, id) && (index === 0 || value[index - 1] < id)),
    multiOption: true,
    hasOption: (field, id) => Object.hasOwn(field.options, id),
  }),
  relation: rule({
    type: 'relation',
    validate: (field) => isBaseId(field.targetTableId),
    target: (field) => field.targetTableId,
  }),
  formula: rule({ type: 'formula', validate: (field) => isBaseFormula(field.formula) }),
});
export const defaultBaseFields: BaseFieldLookup = (type) =>
  Object.hasOwn(builtinBaseFields, type) ? builtinBaseFields[type as keyof typeof builtinBaseFields] : undefined;
