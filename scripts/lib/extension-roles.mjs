/** Shared role predicates for the editor's business and presentation extension contracts. */
export function extensionRoles({ contract, derivesFrom }) {
  const isBusinessPlugin = derivesFrom([
    contract('@searsuite/sear-domain-state', 'StatePlugin'),
    contract('@searsuite/sear-assembly-workbook-kernel', 'WorkbookPlugin'),
    contract('@searsuite/sear-assembly-doc', 'SheetEmbeddedEditorPlugin'),
  ]);
  const isViewExtension = derivesFrom([
    contract('@searsuite/sear-render-event-engine', 'ViewExtension'),
    contract('@searsuite/sear-assembly-plugin', 'PresentationPlugin'),
    contract('@searsuite/sear-assembly-setup', 'BaseBookNavigationView'),
  ]);
  return { isBusinessPlugin, isViewExtension };
}
