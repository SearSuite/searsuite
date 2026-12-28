import {
  createBaseKernelEditor,
  type BaseEditor,
  type BaseKernelConfiguration,
} from '@searsuite/sear-assembly-base-kernel';
import { NodePlatform } from '@searsuite/sear-node-adapters';

export type HeadlessBaseEditor = BaseEditor;
export type HeadlessBaseEditorOptions = Omit<BaseKernelConfiguration, 'adapters'>;

/** Shares Base business composition without allocating render or input services. */
export function createHeadlessBaseEditor(options: HeadlessBaseEditorOptions): HeadlessBaseEditor {
  return createBaseKernelEditor({ ...options, adapters: { platform: NodePlatform } });
}
