import { createSheetEditor } from '@searsuite/sear-assembly-setup';
import { bindWorkbookCallbacks, createWorkbookRuntime, type WorkbookEditor } from '@searsuite/sear-assembly-workbook-kernel';
import { type WorkbookEditorConfiguration } from './WorkbookEditorContracts';

/** Attaches visual Sheet sessions to the shared Workbook business runtime. */
export function createWorkbookEditor(configuration: WorkbookEditorConfiguration): WorkbookEditor {
  const {
    viewport, sheetViews, presentationPlugins, sheetEditorFactory, adapters,
    documentState, sessionState, plugins, sheetPlugins,
  } = configuration;
  return createWorkbookRuntime({
    documentState,
    ...(sessionState && { sessionState }),
    ...(plugins && { plugins }),
    ...(sheetPlugins && { sheetPlugins }),
    ...bindWorkbookCallbacks(configuration),
    adapters,
    sheetClientFactory: (input) => {
      const sheet = {
        ...input.configuration,
        adapters,
        ...(viewport ? { viewport } : {}),
        ...(sheetViews ? { viewExtensions: sheetViews } : {}),
        ...(presentationPlugins ? { presentationPlugins } : {}),
      };
      return sheetEditorFactory ? sheetEditorFactory.call(configuration, { ...input, configuration: sheet }) : createSheetEditor(sheet);
    },
  });
}
