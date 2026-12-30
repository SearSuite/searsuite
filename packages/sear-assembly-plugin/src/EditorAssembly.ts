import { Container } from '@searsuite/sear-foundation-di';
import { EditorLifecycleError, EditorLifecycleErrorCode } from './EditorLifecycleError';
import { EditorLifecycleStack } from './EditorLifecycleStack';

/** Own one isolated container. Roll back partial assembly through the same reverse-order cleanup as teardown. */
export function assembleEditor<Editor>(
  assemble: (container: Container, lifecycle: EditorLifecycleStack) => Editor,
): Editor {
  const container = new Container();
  const lifecycle = new EditorLifecycleStack();
  lifecycle.add(() => container.reset());
  try {
    return assemble(container, lifecycle);
  } catch (error) {
    try {
      lifecycle.dispose();
    } catch (cleanup) {
      throw new EditorLifecycleError(
        EditorLifecycleErrorCode.SetupAndCleanupFailed,
        'Editor setup and cleanup both failed.',
        { errors: [error, cleanup] },
        { cause: error },
      );
    }
    throw error;
  }
}

interface KernelAssembly<Editor> {
  readonly editor: Editor;
  initialize(): void;
  start(): void;
  seal(): void;
  sealCommands(): void;
  beginTeardown?(): void;
}

/** Headless editors run the same business lifecycle without registering any presentation services. */
export function assembleKernel<Editor>(
  prepare: (container: Container, lifecycle: EditorLifecycleStack) => KernelAssembly<Editor>,
  onCreated?: (editor: Editor) => void,
): Editor {
  return assembleEditor((container, lifecycle) => {
    const kernel = prepare(container, lifecycle);
    if (kernel.beginTeardown) lifecycle.add(() => kernel.beginTeardown?.());
    kernel.initialize();
    kernel.start();
    kernel.seal();
    onCreated?.(kernel.editor);
    kernel.sealCommands();
    return kernel.editor;
  });
}
