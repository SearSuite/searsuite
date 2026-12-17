import { Injectable } from '@searsuite/sear-foundation-di';
import { assertCellExtensionWrite } from './CellExtensionWriteBoundary';
import { CellType } from './CellType';
import { SheetHorizontalAlignment } from './SheetHorizontalAlignment';

/** Editor-local default alignment semantics for persisted cell types. */
@Injectable()
export class CellDefaultAlignmentRegistry {
  public static readonly symbol = Symbol.for('CellDefaultAlignmentRegistry');
  readonly #alignments = new Map<string, { readonly alignment: SheetHorizontalAlignment }>();

  /** Registers a type's default alignment and restores the previous value on disposal. */
  public register(type: string, alignment: SheetHorizontalAlignment): () => void {
    assertCellExtensionWrite(this);
    const previous = this.#alignments.get(type);
    const entry = Object.freeze({ alignment });
    this.#alignments.set(type, entry);
    return () => {
      assertCellExtensionWrite(this);
      if (this.#alignments.get(type) !== entry) return;
      if (previous === undefined) this.#alignments.delete(type);
      else this.#alignments.set(type, previous);
    };
  }

  /** Reads the registered default or leaves the cell's ordinary default in effect. */
  public read(type: string): SheetHorizontalAlignment | null {
    return this.#alignments.get(type)?.alignment ?? null;
  }
}

/** Installs alignment defaults for the built-in and persisted numeric cell identifiers. */
export function createDefaultCellAlignmentRegistry(): CellDefaultAlignmentRegistry {
  const registry = new CellDefaultAlignmentRegistry();
  [CellType.Number, 'date', 'currency', 'percent'].forEach((type) =>
    registry.register(type, SheetHorizontalAlignment.Right),
  );
  return registry;
}
