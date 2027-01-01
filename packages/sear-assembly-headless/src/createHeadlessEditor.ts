import { createNodeRuntimeAdapters } from './node/createNodeRuntimeAdapters';
import { type SheetEditor } from '@searsuite/sear-assembly-commands';
import { createSheetKernelEditor, type SheetKernelConfiguration } from '@searsuite/sear-assembly-sheet-kernel';
import {
  bindWorkbookCallbacks,
  createWorkbookRuntime,
  type WorkbookEditor,
  type WorkbookRuntimeConfiguration,
} from '@searsuite/sear-assembly-workbook-kernel';
import { type FormulaDateSystem, type FormulaIterationSettings } from '@searsuite/sear-domain-formula-engine';
import { type CollabTransport } from '@searsuite/sear-plugin-collab';

/** Node-owned clock and calculation settings shared by Sheet and Workbook hosts. */
export interface HeadlessCalculationOptions {
  readonly currentDateTime?: () => number;
  readonly dateSystem?: FormulaDateSystem;
  readonly iteration?: FormulaIterationSettings;
}

/** Optional Node host capabilities; omitted collaboration installs no channel or transport. */
export interface HeadlessHostOptions extends HeadlessCalculationOptions {
  readonly collabTransport?: new (...args: never[]) => CollabTransport;
}

/** Business-only Sheet options with Node host services supplied by this assembly. */
export type HeadlessEditorOptions = Omit<SheetKernelConfiguration, 'adapters'> & HeadlessHostOptions;
/** Business-only Workbook options with Node host services supplied by this assembly. */
export type HeadlessWorkbookEditorOptions = Omit<WorkbookRuntimeConfiguration, 'adapters'> & HeadlessHostOptions;
/** The neutral Sheet business facade returned by the Node assembly. */
export type HeadlessEditor = SheetEditor;
/** The neutral Workbook business facade returned by the Node assembly. */
export type HeadlessWorkbookEditor = WorkbookEditor;

/** Creates a Sheet business kernel without allocating a scene, renderer or native input adapter. */
export function createHeadlessEditor(options: HeadlessEditorOptions): HeadlessEditor {
  const { registerSheetServices, onCreated } = options;
  return createSheetKernelEditor({
    sheetState: options.sheetState,
    ...(options.sessionState && { sessionState: options.sessionState }),
    ...(options.plugins && { plugins: options.plugins }),
    ...(options.devicePixelRatio !== undefined && { devicePixelRatio: options.devicePixelRatio }),
    ...(options.cellFontSize !== undefined && { cellFontSize: options.cellFontSize }),
    ...(options.cellFontFamily !== undefined && { cellFontFamily: options.cellFontFamily }),
    ...(registerSheetServices && { registerSheetServices: registerSheetServices.bind(options) }),
    ...(onCreated && { onCreated: onCreated.bind(options) }),
    adapters: createNodeRuntimeAdapters(options),
  });
}

/** Creates a Workbook whose mounted Sheets use business kernels directly. */
export function createHeadlessWorkbookEditor(options: HeadlessWorkbookEditorOptions): HeadlessWorkbookEditor {
  const { sheetClientFactory } = options;
  return createWorkbookRuntime({
    documentState: options.documentState,
    ...(options.sessionState && { sessionState: options.sessionState }),
    ...(options.plugins && { plugins: options.plugins }),
    ...(options.sheetPlugins && { sheetPlugins: options.sheetPlugins }),
    ...(sheetClientFactory && { sheetClientFactory: sheetClientFactory.bind(options) }),
    ...bindWorkbookCallbacks(options),
    adapters: createNodeRuntimeAdapters(options),
  });
}
