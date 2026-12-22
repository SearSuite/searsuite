import { SheetPlugin } from '@searsuite/sear-assembly-commands';
import {
  InsertDocTextCommand,
  type SheetEmbeddedEditorPlugin,
  type SheetEmbeddedEditorPluginContext,
} from '@searsuite/sear-assembly-doc';
import { DocCommitObservation, ReadDocDocumentQuery, ReadDocTextQuery } from '@searsuite/sear-assembly-doc-kernel';
import { createHeadlessDocEditor, createHeadlessEditor } from '@searsuite/sear-assembly-headless';
import {
  PluginKey,
  SessionStateRestorePhase,
  defineSessionState,
  type PluginTransactionOTContribution,
  type SessionStateRegistry,
} from '@searsuite/sear-assembly-plugin';
import {
  BoardDocView,
  BoardSheetView,
  BoardSelectionView,
  SetBoardSelectionCommand,
  ReadBoardSelectionQuery,
  createBoardEditor,
  createDocEditor,
  createSheetEditor,
  type BoardEditorConfiguration,
  type EmbeddedDocViewOptions,
  type EmbeddedSheetViewOptions,
  type DocEditorConfiguration,
  type SheetEditorConfiguration,
} from '@searsuite/sear-assembly-setup';
import { createWorkbookEditor, type WorkbookEditorConfiguration } from '@searsuite/sear-assembly-workbook';
import {
  ExportWorkbookStateCommand,
  WorkbookPlugin,
  defineWorkbookCommand,
  defineWorkbookRuntimeCapability,
  deserializeWorkbookDocumentState,
  serializeWorkbookDocumentState,
  type WorkbookCommandBus,
  type WorkbookPluginContext,
  type WorkbookPluginImplementation,
  type WorkbookRuntimeExtensionRegistry,
} from '@searsuite/sear-assembly-workbook-kernel';
import { type SheetCellStyleRegistry } from '@searsuite/sear-domain-cell-types';
import { type CollaborationContributorRegistry } from '@searsuite/sear-domain-collaboration';
import { FormulaWebServiceDefinition, type EvalContext } from '@searsuite/sear-domain-formula-engine';
import { ENCODEURL, FILTERXML, FormulaWebServiceCache, WEBSERVICE } from '@searsuite/sear-domain-formula-engine-ts';
import {
  OTTransformPriority,
  type OTEncodedValue,
  type OTOperation,
  type OTTransformRelation,
  type TransactionOTDefinition,
} from '@searsuite/sear-domain-ot';
import { type Transaction } from '@searsuite/sear-domain-transaction';
import { Injectable } from '@searsuite/sear-foundation-di';
import {
  defineStateObservation,
  type ObservationRegistry,
  type StateObservationSource,
} from '@searsuite/sear-foundation-subscription';
import { NodePlatform } from '@searsuite/sear-node-adapters';
import {
  CheckboxRemovalMode,
  InsertCheckboxesCommand,
  ReadCheckboxRangeQuery,
  ToggleCheckboxesCommand,
} from '@searsuite/sear-plugin-checkbox';
import { type CollaborationChannel } from '@searsuite/sear-plugin-collab';
import { DropdownMode, PickDropdownOptionCommand, ReadDropdownCellQuery } from '@searsuite/sear-plugin-dropdown';
import { DocumentStateCodecRegistry } from '@searsuite/sear-plugin-export';

const IncrementCommand = defineWorkbookCommand<void, number>('external.consumer.increment');
const CountObservation = defineStateObservation<number>('external.consumer.count');
const CountSessionState = defineSessionState<number>('external.consumer.count');
const CountCapability = defineWorkbookRuntimeCapability<{ getCount(): number }>('external.consumer.count');
const externalDocumentStateRegistry = new DocumentStateCodecRegistry<Record<string, unknown>>();
void externalDocumentStateRegistry;

/** Compiles the public Web formula/cache extension surface without workspace resolution. */
function registerExternalWebService(context: WorkbookPluginContext, evaluation: EvalContext): () => void {
  const cache = new FormulaWebServiceCache(async (url) => {
    const response = await context.runtime.formula.webService.request(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text;
  });
  evaluation.xmlXPath = context.runtime.formula.xmlXPath;
  const unregister = context.runtime.formula.externalServices.register(FormulaWebServiceDefinition, cache);
  for (const formula of [ENCODEURL, FILTERXML, WEBSERVICE]) void formula.descriptor;
  return () => {
    unregister();
    cache.destroy();
  };
}
void registerExternalWebService;

interface CounterOperation extends OTOperation {
  readonly delta: number;
}

const CounterTransactionOT: TransactionOTDefinition<CounterOperation> = {
  id: 'external.counter',
  version: 1,
  isOperation(operation): operation is CounterOperation {
    return typeof (operation as Partial<CounterOperation>).delta === 'number';
  },
  encode(operations): OTEncodedValue {
    return operations.map((operation) => ({ p: [...operation.p], delta: operation.delta }));
  },
  decode(payload): CounterOperation[] {
    if (!Array.isArray(payload) || !payload.every((value) => CounterTransactionOT.isOperation(value as OTOperation))) {
      throw new Error('Invalid external counter payload.');
    }
    return payload.map((operation) => ({ p: [...operation.p], delta: operation.delta }));
  },
  invert(operations): CounterOperation[] {
    return [...operations].reverse().map((operation) => ({ p: [...operation.p], delta: -operation.delta }));
  },
};

const CounterTransactionOTRelation: OTTransformRelation<CounterOperation, CounterOperation> = {
  left: CounterTransactionOT,
  right: CounterTransactionOT,
  transformPair(left, right, _priority: OTTransformPriority) {
    return { left: [...left], right: [...right] };
  },
};

@Injectable()
class ExternalCollaborativeSheetPlugin extends SheetPlugin<number> {
  public static readonly symbol = Symbol.for('ExternalCollaborativeSheetPlugin');
  public override readonly transactionOT = {
    ownerId: 'external.counter',
    definition: CounterTransactionOT,
    relations: [CounterTransactionOTRelation],
    collaborative: true,
  } satisfies PluginTransactionOTContribution<CounterOperation>;

  public constructor() {
    super({ key: new PluginKey('ExternalCollaborativeSheetPlugin'), state: 0 });
  }

  public apply(state: number, transaction: Transaction): number {
    return transaction.operations.reduce(
      (value, operation) => value + (CounterTransactionOT.isOperation(operation) ? operation.delta : 0),
      state,
    );
  }

  public registerState() {
    return { key: this.key, state: this.getState(), dataEngine: { enabled: false } };
  }

  public registerCellStyles(registry: SheetCellStyleRegistry): void {
    registry.register({
      id: 'external.cell-style',
      properties: ['stroke'],
      read: () => ({ stroke: '#336699' }),
    });
  }
}

function registerExternalAuthorityContributor(registry: CollaborationContributorRegistry): () => void {
  return registry.register('external.counter', CounterTransactionOT, [CounterTransactionOTRelation]);
}

function registerExternalClientContributor(channel: CollaborationChannel): void {
  channel.registerContributor({
    ownerId: 'external.counter',
    definition: CounterTransactionOT,
    relations: [CounterTransactionOTRelation],
  });
}

void registerExternalAuthorityContributor;
void registerExternalClientContributor;

@Injectable()
class ExternalWorkbookPlugin extends WorkbookPlugin {
  public static readonly symbol = Symbol.for('ExternalWorkbookPlugin');

  #count = 0;
  readonly #listeners = new Set<(count: number) => void>();

  public registerCommands(commands: WorkbookCommandBus): void {
    commands.register(IncrementCommand, () => {
      this.#count += 1;
      this.#listeners.forEach((listener) => listener(this.#count));
      return this.#count;
    });
  }

  public registerObservations(observations: ObservationRegistry): void {
    const source: StateObservationSource<number> = {
      getSnapshot: () => this.#count,
      subscribe: (listener) => {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
      },
    };
    observations.register(CountObservation, source);
  }

  public registerSessionState(session: SessionStateRegistry): void {
    session.register(CountSessionState, {
      restorePhase: SessionStateRestorePhase.BeforeInitialize,
      capture: () => this.#count,
      restore: (count) => {
        this.#count = count;
      },
    });
  }

  public registerCapabilities(capabilities: WorkbookRuntimeExtensionRegistry): void {
    capabilities.register(CountCapability, { getCount: () => this.#count });
  }

  public initialize(_context: WorkbookPluginContext): () => void {
    return () => this.#listeners.clear();
  }
}

const ExternalWorkbookPluginImplementation =
  ExternalWorkbookPlugin satisfies WorkbookPluginImplementation<ExternalWorkbookPlugin>;

declare const sheetConfiguration: SheetEditorConfiguration;
declare const docConfiguration: DocEditorConfiguration;
declare const workbookConfiguration: WorkbookEditorConfiguration;

const platform = new NodePlatform();
const headless = createHeadlessEditor({
  sheetState: sheetConfiguration.sheetState,
  currentDateTime: () => platform.currentDateTime(),
});
headless.destroy();

const sheet = createSheetEditor({
  ...sheetConfiguration,
  plugins: [...(sheetConfiguration.plugins ?? []), ExternalCollaborativeSheetPlugin],
});
const doc = createDocEditor(docConfiguration);
const workbook = createWorkbookEditor({
  ...workbookConfiguration,
  plugins: [...(workbookConfiguration.plugins ?? []), ExternalWorkbookPluginImplementation],
});

sheet.destroy();
doc.destroy();
workbook.commands.run(IncrementCommand, void 0);
workbook.observations.getSnapshot(CountObservation);
workbook.services.require(CountCapability).getCount();
workbook.document.getState();
workbook.sheets.getActiveId();
workbook.sheets.getActiveEditor();
workbook.sheets.getEditor(workbook.sheets.getActiveId());
deserializeWorkbookDocumentState(
  serializeWorkbookDocumentState(workbook.commands.run(ExportWorkbookStateCommand, void 0).result.documentState),
);
workbook.destroy();

function checkboxConsumer(editor: ReturnType<typeof createSheetEditor>) {
  const range = { anchor: [0, 0] as [number, number], focus: [2, 0] as [number, number] };
  editor.commands.run(InsertCheckboxesCommand, range);
  editor.commands.run(ToggleCheckboxesCommand, range);
  const state = editor.queries.run(ReadCheckboxRangeQuery, range);
  return { checked: state.checked, removal: CheckboxRemovalMode.Text };
}
void checkboxConsumer;

function dropdownConsumer(editor: ReturnType<typeof createSheetEditor>) {
  const target = { row: 3, column: 0 };
  const state = editor.queries.run(ReadDropdownCellQuery, target);
  if (state?.options.length)
    editor.commands.run(PickDropdownOptionCommand, { ...target, ruleId: state.ruleId, label: state.options[0]!.label });
  return DropdownMode.Multiple;
}
void dropdownConsumer;

const embeddedPolicy: SheetEmbeddedEditorPlugin = {
  key: 'consumer.embedded-policy',
  transformInput(input, context) {
    const document = context.document;
    void document;
    return input;
  },
};
void embeddedPolicy;
type WithoutKeys<T, Forbidden extends PropertyKey> = Extract<Forbidden, keyof T> extends never ? true : never;
const embeddedContextIsNeutral: WithoutKeys<SheetEmbeddedEditorPluginContext, 'editor' | 'core' | 'renderContext'> =
  true;
const embeddedPolicyIsSemantic: WithoutKeys<SheetEmbeddedEditorPlugin, 'onRender' | 'render' | 'onMouseDown'> = true;
void embeddedContextIsNeutral;
void embeddedPolicyIsSemantic;

const independentDoc = createHeadlessDocEditor({ documentState: { document: [] } });
independentDoc.commands.run(InsertDocTextCommand, { text: 'Independent' });
const independentDocText: string = independentDoc.queries.run(ReadDocTextQuery, undefined);
const independentDocDocument = independentDoc.queries.run(ReadDocDocumentQuery, undefined).document;
const unsubscribeDoc = independentDoc.observations.subscribe(DocCommitObservation, (commit) => {
  void commit.revision;
});
void independentDocText;
void independentDocDocument;
unsubscribeDoc();
independentDoc.destroy();

/** Compiles the DI-selected Board resource view contracts against packed public packages. */
function createExternalBoard(
  configuration: Omit<BoardEditorConfiguration, 'viewExtensions'>,
  doc: EmbeddedDocViewOptions,
  sheet: EmbeddedSheetViewOptions,
) {
  const editor = createBoardEditor({
    ...configuration,
    adapters: {
      ...configuration.adapters,
      registerEnvironment(container) {
        configuration.adapters.registerEnvironment?.(container);
        container.registerBorrowedInstance(BoardDocView.optionsSymbol, doc);
        container.registerBorrowedInstance(BoardSheetView.optionsSymbol, sheet);
      },
    },
    viewExtensions: [BoardDocView, BoardSheetView, BoardSelectionView],
  });
  editor.commands.run(SetBoardSelectionCommand, []);
  const selected: readonly string[] = editor.queries.run(ReadBoardSelectionQuery, undefined);
  void selected;
  return editor;
}
void createExternalBoard;
