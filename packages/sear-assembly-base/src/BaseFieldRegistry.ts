import {
  isBaseId,
  type BaseField,
  type BaseFieldLookup,
  type BaseFieldRules,
  type BaseValue,
} from '@searsuite/sear-domain-base';
import { type FormulaValue } from '@searsuite/sear-domain-formula-engine';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import type { BaseCellAddress, BaseCellResult } from './BaseCommands';

/** A field sees its own value and address, never a mutable document or transaction. */
export interface BaseFieldReadContext extends BaseCellAddress {
  /** Stored value at this address, or null for an absent entry. */
  readonly value: BaseValue | null;
  /** Returns record identifiers linked from this cell. */
  targets(): string[];
}

/** One contribution supplies storage semantics, user-visible projection and formula coercion. */
export interface BaseFieldDefinition<K extends BaseField['type'] = BaseField['type']> extends BaseFieldRules<K> {
  /** Projects stored or linked data into a query result. */
  read?(field: BaseField<K>, cell: BaseFieldReadContext): BaseCellResult;
  /** Supplies the formula operand for a blank cell. */
  missingFormulaValue?(): FormulaValue;
  /** Converts a stored value into an operand for the formula engine. */
  toFormulaValue?(field: BaseField<K>, value: BaseValue): FormulaValue;
  /** Extracts the source of a calculated field. */
  expression?(field: BaseField<K>): string;
}

/** Field storage contracts are fixed before the first snapshot is admitted to this editor. */
@Injectable()
export class BaseFieldRegistry {
  /** Resolves this book’s field registry. */
  public static readonly symbol = Symbol.for('BaseFieldRegistry');
  readonly #fields = new Map<string, BaseFieldDefinition>();
  #sealed = false;
  #evaluate: ((address: BaseCellAddress) => BaseCellResult) | undefined;

  /** Expression fields can reuse the formula owner's projection without resolving its implementation. */
  public registerExpressionReader(read: (address: BaseCellAddress) => BaseCellResult): void {
    if (this.#sealed || this.#evaluate) throw new SearError('Base expression reader is already bound or sealed.');
    this.#evaluate = read;
  }

  /** Adds a field definition before schema validation starts. */
  public register<K extends BaseField['type']>(definition: BaseFieldDefinition<K>): void {
    if (this.#sealed) throw new SearError('Base field registration is closed.');
    if (!isBaseId(definition.type) || this.#fields.has(definition.type))
      throw new SearError('Duplicate or invalid Base field type.');
    if (definition.multiOption && (!definition.hasOption || !definition.accepts))
      throw new SearError('Option fields require membership and value rules.');
    if (definition.expression && definition.accepts) throw new SearError('Computed fields are read-only.');
    // Capture method identity once, including providers implemented by injected classes.
    const methods = { ...definition, type: definition.type };
    for (const key of [
      'validate',
      'accepts',
      'hasOption',
      'target',
      'expression',
      'read',
      'toFormulaValue',
      'missingFormulaValue',
    ] as const) {
      const handler = definition[key];
      if (handler) Object.defineProperty(methods, key, { value: handler.bind(definition), enumerable: true });
    }
    this.#fields.set(definition.type, Object.freeze(methods) as BaseFieldDefinition);
  }

  /** Closes field registration for this book. */
  public seal(): void {
    if (this.#sealed) return;
    for (const [type, definition] of this.#fields) {
      if (!definition.expression || definition.read) continue;
      const evaluate = this.#evaluate;
      if (!evaluate) throw new SearError('Missing Base expression reader.');
      this.#fields.set(
        type,
        Object.freeze({ ...definition, read: (_: BaseField, address: BaseFieldReadContext) => evaluate(address) }),
      );
    }
    this.#sealed = true;
    Object.freeze(this);
  }

  /** Looks up storage rules for snapshot validation and OT. */
  public readonly lookup: BaseFieldLookup = (type) => this.#fields.get(type);

  /** Resolves an installed field definition or reports an unsupported type. */
  public get(type: string): BaseFieldDefinition {
    const field = this.#fields.get(type);
    if (!field) throw new SearError('Unknown Base field type.');
    return field;
  }
}
