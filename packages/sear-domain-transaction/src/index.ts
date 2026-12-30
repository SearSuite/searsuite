/**
 * Transaction contracts for pipelines and operation ownership.
 *
 * @packageDocumentation
 */

import { type OwnerKey } from '@searsuite/sear-foundation-common';
import { SearError } from '@searsuite/sear-foundation-error';

import { type Operation, type OTOperation } from '@searsuite/sear-domain-ot';
export {};

/** Metadata key describing where a transaction originated. */
export const TRANSACTION_ORIGIN_META_KEY = 'transaction:origin';

/** Session-only identity shared by detached commit callbacks and the corresponding history replays. */
export const TRANSACTION_LINEAGE_META_KEY = 'transaction:lineage';

/** Stable transaction origins observed by cross-cutting runtime features. */
export enum TransactionOrigin {
  Local = 'local',
  Remote = 'remote',
  History = 'history',
}

const transactionFactoryToken = Symbol('TransactionFactory');

// export interface Transaction {
//     pluginKey: PluginKey,
// }

/** Stable owner key accepted by a transaction. */
export type TransactionPluginKey = OwnerKey;

/** Transaction public API. */
export class Transaction<OperationType extends OTOperation = Operation> {
  /** Stable plugin key for Transaction. */
  public readonly pluginKey: TransactionPluginKey;
  /** Operations carried by Transaction. */
  public readonly operations: OperationType[] = [];
  /** Metadata attached to Transaction. */
  public readonly meta: Record<string, unknown> = {};

  /** @internal Transactions are constructed only by createTransaction(). */
  constructor(pluginKey: TransactionPluginKey, factoryToken: typeof transactionFactoryToken) {
    if (factoryToken !== transactionFactoryToken)
      throw new SearError('Transaction must be created through createTransaction().', { pluginKey });
    this.pluginKey = pluginKey;
  }

  /** Updates the meta. */
  setMeta(key: string, value: unknown): this {
    this.meta[key] = value;
    return this;
  }

  /** Returns the meta. */
  getMeta<T>(key: string): T | undefined {
    return this.meta[key] as T | undefined;
  }

  /** Adds the operation. */
  addOperation(operations: readonly OperationType[]) {
    // A structural command can exceed the engine's function argument limit.
    const count = operations.length;
    for (let index = 0; index < count; index++) this.operations.push(operations[index]!);
  }

  // setTransactionType(type: TransactionType) {
  //     this.type = type;
  // }
}

/** Creates a transaction with copied operations and metadata. */
export function createTransaction<OperationType extends OTOperation = Operation>(
  pluginKey: TransactionPluginKey,
  operations: readonly OperationType[] = [],
  meta: Readonly<Record<string, unknown>> = {},
): Transaction<OperationType> {
  const transaction = new Transaction<OperationType>(pluginKey, transactionFactoryToken);
  transaction.addOperation(operations);
  Object.entries(meta).forEach(([key, value]) => transaction.setMeta(key, value));
  return transaction;
}
