import {
  createDocKernelEditor,
  type DocEditor,
  type DocKernelConfiguration,
} from '@searsuite/sear-assembly-doc-kernel';
import { NodePlatform } from '@searsuite/sear-node-adapters';

/** Document business configuration with Node-owned platform services. */
export type HeadlessDocEditorOptions = Omit<DocKernelConfiguration, 'adapters'>;
/** The same independent document facade used by other hosts. */
export type HeadlessDocEditor = DocEditor;

/** Creates a document business runtime without injecting empty presentation services. */
export function createHeadlessDocEditor(options: HeadlessDocEditorOptions): HeadlessDocEditor {
  const { onCreated } = options;
  return createDocKernelEditor({
    documentState: options.documentState,
    ...(options.sessionState && { sessionState: options.sessionState }),
    ...(options.plugins && { plugins: options.plugins }),
    ...(options.collaboration && { collaboration: options.collaboration }),
    ...(onCreated && { onCreated: onCreated.bind(options) }),
    ...(options.defaultPlugins !== undefined && { defaultPlugins: options.defaultPlugins }),
    adapters: { platform: NodePlatform },
  });
}
