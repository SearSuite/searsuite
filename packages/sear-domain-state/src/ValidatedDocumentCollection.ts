/** Feature-owned validation and diagnostics for a persisted record collection. */
export interface DocumentCollectionPolicy<RecordType> {
  validate(value: RecordType): RecordType;
  invalidState(): Error;
  duplicateId(id: string): Error;
  lockedState(): Error;
}

/** Durable records with unique ids, detached reads, and a command-controlled write lock. */
export abstract class ValidatedDocumentCollection<RecordType extends { id: string }> {
  readonly #records = new Map<string, RecordType>();
  #mutationsLocked = false;
  readonly #policy: DocumentCollectionPolicy<RecordType>;

  protected constructor(records: readonly RecordType[], policy: DocumentCollectionPolicy<RecordType>) {
    this.#policy = Object.freeze({ ...policy });
    if (!Array.isArray(records)) throw policy.invalidState();
    for (const record of records) {
      const value = policy.validate(record);
      if (this.#records.has(value.id)) throw policy.duplicateId(value.id);
      this.#records.set(value.id, value);
    }
  }

  public get(id: string): RecordType | null {
    const value = this.#records.get(id);
    return value ? cloneRecord(value) : null;
  }

  public list(): RecordType[] {
    return [...this.#records.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(cloneRecord);
  }

  public set(record: RecordType): void {
    if (this.#mutationsLocked) throw this.#policy.lockedState();
    const value = this.#policy.validate(record);
    this.#records.set(value.id, value);
  }

  public delete(id: string): void {
    if (this.#mutationsLocked) throw this.#policy.lockedState();
    this.#records.delete(id);
  }

  public lockMutations(): void {
    this.#mutationsLocked = true;
  }
}

function cloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
