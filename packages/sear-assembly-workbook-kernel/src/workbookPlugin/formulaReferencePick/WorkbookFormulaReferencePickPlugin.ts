import { Injectable, Inject } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { SearError } from '@searsuite/sear-foundation-error';

import type { Point } from '@searsuite/sear-foundation-rect';
import {
  CancelCellEditCommand,
  FormulaReferencePickService,
  ReadFormulaEditDraftQuery,
  RestoreFormulaEditDraftCommand,
  findTrailingSheetQualifierStart,
  formatPickedReference,
  remapFormulaDraftSheets,
  type FormulaEditDraft,
  type PickedReferenceKind,
} from '@searsuite/sear-plugin-cell-editor';
import { EnsureSelectionVisibleCommand } from '@searsuite/sear-plugin-selection';
import { ActivateWorkbookSheetCommand } from '../../WorkbookCommands';
import type { WorkbookCommandBus } from '../../WorkbookCommandBus';
import {
  CancelWorkbookFormulaReferencePickCommand,
  CaptureWorkbookFormulaDraftCommand,
  PickWorkbookFormulaReferenceCommand,
  RestoreWorkbookFormulaDraftCommand,
} from './WorkbookFormulaReferencePickCommands';
import {
  WorkbookPlugin,
  type WorkbookCompanionSheetService,
  type WorkbookPluginContext,
} from '../../WorkbookPluginContracts';
import type { WorkbookTransactionCommittedEvent } from '../../WorkbookTransaction';

/** Retains one formula edit while its source sheet is temporarily unmounted. */
@Injectable()
export class WorkbookFormulaReferencePickPlugin extends WorkbookPlugin implements FormulaReferencePickService {
  readonly #platform: Platform;

  public static readonly symbol = Symbol.for('WorkbookFormulaReferencePickPlugin');
  #context: WorkbookPluginContext | null = null;
  #pending: { sourceId: string; draft: FormulaEditDraft; bindings: ReadonlyMap<string, string>; reference?: string } | null = null;
  #returnTimer: number | null = null;
  #revealTimer: number | null = null;

  constructor(@Inject(Platform.symbol) platform: Platform) {
    super();
    this.#platform = platform;
  }

  public getSheetServices(): readonly WorkbookCompanionSheetService[] {
    return [{ token: FormulaReferencePickService.symbol, value: this }];
  }

  public registerCommands(commands: WorkbookCommandBus): void {
    commands.register(CaptureWorkbookFormulaDraftCommand, () => this.#captureDraft());
    commands.register(PickWorkbookFormulaReferenceCommand, (input) =>
      this.#applyPickedReference(input.start, input.end, input.kind),
    );
    commands.register(CancelWorkbookFormulaReferencePickCommand, () => this.#cancelPick());
    commands.register(RestoreWorkbookFormulaDraftCommand, () => this.#restoreAtSource());
  }

  public initialize(context: WorkbookPluginContext): () => void {
    this.#context = context;
    return () => {
      if (this.#returnTimer !== null) this.#platform.clearTimeout(this.#returnTimer);
      if (this.#revealTimer !== null) this.#platform.clearTimeout(this.#revealTimer);
      this.#returnTimer = null;
      this.#revealTimer = null;
      this.#pending = null;
      this.#context = null;
    };
  }

  public onBeforeSheetActivation(): void {
    this.#context?.runtime.commands.run(CaptureWorkbookFormulaDraftCommand, void 0);
  }

  public onSheetActivationFailed(): void {
    this.#context?.runtime.commands.run(RestoreWorkbookFormulaDraftCommand, void 0);
  }

  public onTransactionCommitted(event: WorkbookTransactionCommittedEvent): void {
    if (event.before.activeSheetId === event.after.activeSheetId) return;
    this.#context?.runtime.commands.run(RestoreWorkbookFormulaDraftCommand, void 0);
  }

  public hasPendingPick(): boolean {
    const runtime = this.#context?.runtime;
    return !!this.#pending && !!runtime && runtime.sheets.getActiveId() !== this.#pending.sourceId;
  }

  public pick(start: Point, end: Point, kind: PickedReferenceKind = 'cell'): void {
    this.#context?.runtime.commands.run(PickWorkbookFormulaReferenceCommand, { start, end, kind });
  }

  #applyPickedReference(start: Point, end: Point, kind?: PickedReferenceKind) {
    this.#assertCommandBoundary();
    const pending = this.#pending;
    const runtime = this.#context?.runtime;
    if (!pending || !runtime || !this.hasPendingPick()) return { applied: false };
    const targetId = runtime.sheets.getActiveId();
    const target = runtime.document.getState().sheets.find((sheet) => sheet.id === targetId);
    if (!target) return { applied: false };
    pending.reference = formatPickedReference(start, end, target.name, kind === 'column' ? kind : 'cell');
    if (pending.draft.pickedReferenceStart !== undefined) {
      pending.draft = { ...pending.draft, selectionStart: pending.draft.pickedReferenceStart };
    } else if (pending.draft.selectionStart === pending.draft.selectionEnd) {
      const qualifierStart = findTrailingSheetQualifierStart(pending.draft.text, pending.draft.selectionStart);
      if (qualifierStart !== null) pending.draft = { ...pending.draft, selectionStart: qualifierStart };
    }
    if (this.#returnTimer !== null) this.#platform.clearTimeout(this.#returnTimer);
    this.#returnTimer = this.#platform.setTimeout(() => {
      this.#returnTimer = null;
      if (this.#pending !== pending || !this.#context) return;
      this.#context.runtime.commands.run(ActivateWorkbookSheetCommand, { sheetId: pending.sourceId });
    }, 0);
    return { applied: true };
  }

  public cancelPendingPick(): void {
    this.#context?.runtime.commands.run(CancelWorkbookFormulaReferencePickCommand, void 0);
  }

  #cancelPick() {
    this.#assertCommandBoundary();
    const pending = this.#pending;
    if (!pending || !this.#context) return { applied: false };
    this.#pending = null;
    if (this.#returnTimer !== null) this.#platform.clearTimeout(this.#returnTimer);
    this.#returnTimer = this.#platform.setTimeout(() => {
      this.#returnTimer = null;
      this.#context?.runtime.commands.run(ActivateWorkbookSheetCommand, { sheetId: pending.sourceId });
    }, 0);
    return { applied: true };
  }

  #captureDraft() {
    this.#assertCommandBoundary();
    if (this.#pending) return { applied: false };
    const runtime = this.#context?.runtime;
    if (!runtime) return { applied: false };
    const editor = runtime.sheets.getActiveClient();
    if (!editor.queries.has(ReadFormulaEditDraftQuery) || !editor.commands.has(CancelCellEditCommand)) return { applied: false };
    const draft = editor.queries.run(ReadFormulaEditDraftQuery, void 0);
    if (!draft) return { applied: false };
    editor.commands.run(CancelCellEditCommand, void 0);
    const bindings = new Map(runtime.document.getState().sheets.map((sheet) => [sheet.name.toLowerCase(), sheet.id]));
    this.#pending = { sourceId: runtime.sheets.getActiveId(), draft, bindings };
    return { applied: true };
  }

  #restoreAtSource() {
    this.#assertCommandBoundary();
    const pending = this.#pending;
    const runtime = this.#context?.runtime;
    if (!pending || !runtime || runtime.sheets.getActiveId() !== pending.sourceId) return { applied: false };
    const editor = runtime.sheets.getActiveClient();
    if (!editor.commands.has(RestoreFormulaEditDraftCommand)) return { applied: false };
    const names = new Map(runtime.document.getState().sheets.map((sheet) => [sheet.id, sheet.name]));
    const draft = remapFormulaDraftSheets(pending.draft, (name) => {
      const id = pending.bindings.get(name.toLowerCase());
      return id === undefined ? undefined : names.get(id);
    });
    editor.commands.run(RestoreFormulaEditDraftCommand, {
      draft,
      ...(pending.reference ? { reference: pending.reference } : {}),
    });
    if (this.#revealTimer !== null) this.#platform.clearTimeout(this.#revealTimer);
    this.#revealTimer = this.#platform.setTimeout(() => {
      this.#revealTimer = null;
      if (!this.#context || runtime.sheets.getActiveId() !== pending.sourceId) return;
      const mountedEditor = runtime.sheets.getActiveClient();
      if (mountedEditor !== editor || !mountedEditor.commands.has(EnsureSelectionVisibleCommand)) return;
      mountedEditor.commands.run(EnsureSelectionVisibleCommand, {
        anchor: pending.draft.cell,
        focus: pending.draft.cell,
      });
    }, 0);
    this.#pending = null;
    return { applied: true };
  }

  #assertCommandBoundary(): void {
    if (!this.#context?.runtime.commands.isExecuting()) {
      throw new SearError('Workbook formula reference changes require a Workbook command.');
    }
  }
}
