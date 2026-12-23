import { SearError } from '@searsuite/sear-foundation-error';
import { isInsideCommandExecution, type SheetFormatTransferRegistry, type SheetFormatTransferSnapshot } from '@searsuite/sear-assembly-plugin';
import { type FormatPainterState } from './FormatPainterProtocol';

/** Local brush state borrowed by Sheet editors mounted within one Workbook. */
export class SheetFormatPainterSession {
  public static readonly symbol = Symbol.for('SheetFormatPainterSession');
  #snapshot: SheetFormatTransferSnapshot | null = null;
  #sourceFormats: SheetFormatTransferRegistry | null = null;
  #state: FormatPainterState = Object.freeze({ mode: null, source: null });

  /** Binds writes to the owning Sheet or Workbook command authority. */
  readonly #isExecuting: () => boolean;

  public constructor(isExecuting: () => boolean = isInsideCommandExecution) {
    this.#isExecuting = isExecuting;
    Object.freeze(this);
  }

  public get snapshot(): SheetFormatTransferSnapshot | null { return this.#snapshot; }
  public get state(): FormatPainterState { return this.#state; }

  public visibleState(formats: SheetFormatTransferRegistry): FormatPainterState {
    return this.#sourceFormats === formats
      ? this.#state
      : { mode: this.#state.mode, source: null };
  }

  public start(
    formats: SheetFormatTransferRegistry,
    snapshot: SheetFormatTransferSnapshot,
    state: FormatPainterState,
  ): void {
    this.#assertWrite();
    this.#sourceFormats = formats;
    this.#snapshot = Object.freeze({ plan: snapshot.plan.bind(snapshot) });
    this.#state = Object.freeze({
      mode: state.mode,
      source: state.source ? Object.freeze({
        start: Object.freeze([...state.source.start] as [number, number]),
        end: Object.freeze([...state.source.end] as [number, number]),
      }) : null,
    });
  }

  public clear(): void {
    this.#assertWrite();
    this.#sourceFormats = null;
    this.#snapshot = null;
    this.#state = Object.freeze({ mode: null, source: null });
  }
  #assertWrite(): void {
    if (!this.#isExecuting()) throw new SearError('Format painter session must change through editor.commands.run(...).');
  }
}
