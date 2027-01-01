import { type BoardDocumentState, BoardNodeType } from '@searsuite/sear-domain-board';
import {
  type EmbeddedEditorViewFactory,
  type RenderContext,
} from '@searsuite/sear-render-context';
import { createDocEditor, type DocEditorConfiguration } from '../doc/createDocEditor';
import { ResizeDocViewportCommand, RenderDocViewportCommand } from '../doc/DocViewportCommands';
import { createSheetEditor, type SheetEditorConfiguration } from '../sheet/createSheetEditor';
import { ResizeSheetViewportCommand } from '../sheet/SheetViewportCommands';
import { createBoardEditor, type BoardEditorConfiguration } from '../board/createBoardEditor';
import { ResizeBoardViewportCommand } from '../board/BoardViewCommands';
import { mountEmbeddedEditorSurface } from './EmbeddedEditorSurface';
import { SearError } from '@searsuite/sear-foundation-error';

export interface EmbeddedDocViewOptions {
  resolve(
    resourceId: string,
  ): Omit<DocEditorConfiguration, 'adapters' | 'viewport' | 'renderOnly' | 'devicePixelRatio'>;
  /** The visible target must be the supplied compositing surface. */
  adapters(context: RenderContext): DocEditorConfiguration['adapters'];
}

export interface EmbeddedSheetViewOptions {
  resolve(
    resourceId: string,
  ): Omit<SheetEditorConfiguration, 'adapters' | 'viewport' | 'renderOnly' | 'devicePixelRatio'>;
  /** The visible target must be the supplied compositing surface. */
  adapters(context: RenderContext): SheetEditorConfiguration['adapters'];
}

export interface EmbeddedBoardViewOptions {
  resolve(resourceId: string): BoardDocumentState;
  configuration(): Omit<
    BoardEditorConfiguration,
    'documentState' | 'viewport' | 'renderOnly' | 'ancestry' | 'adapters'
  > & {
    readonly adapters: Omit<BoardEditorConfiguration['adapters'], 'createRenderContext'>;
  };
}

/** Uses the existing full Doc presentation with only drawing extensions selected. */
export function createEmbeddedDocViewFactory(options: EmbeddedDocViewOptions): EmbeddedEditorViewFactory {
  return {
    type: BoardNodeType.Doc,
    mount(request) {
      return mountEmbeddedEditorSurface(request, (context, viewport) => {
        const configuration = options.resolve(request.reference.resourceId);
        const adapters = options.adapters(context);
        const editor = createDocEditor({
          ...configuration,
          viewport,
          renderOnly: true,
          devicePixelRatio: viewport.rasterScale,
          ancestry: request.ancestry,
          adapters,
        });
        return {
          resize: (size) => {
            editor.commands.run(ResizeDocViewportCommand, size);
            // The parent composites this resized surface during its current frame.
            editor.commands.run(RenderDocViewportCommand, undefined);
          },
          destroy: () => editor.destroy(),
        };
      });
    },
  };
}

/** Uses the standalone Sheet grid and all of its business-backed cell renderers. */
export function createEmbeddedSheetViewFactory(options: EmbeddedSheetViewOptions): EmbeddedEditorViewFactory {
  return {
    type: BoardNodeType.Sheet,
    mount(request) {
      return mountEmbeddedEditorSurface(request, (context, viewport) => {
        const adapters = options.adapters(context);
        const editor = createSheetEditor({
          ...options.resolve(request.reference.resourceId),
          viewport,
          renderOnly: true,
          devicePixelRatio: viewport.rasterScale,
          adapters,
        });
        return {
          resize: (size) => {
            editor.commands.run(ResizeSheetViewportCommand, size);
          },
          destroy: () => editor.destroy(),
        };
      });
    },
  };
}

/** Board itself implements the same embedded presentation protocol. */
export function createEmbeddedBoardViewFactory(options: EmbeddedBoardViewOptions): EmbeddedEditorViewFactory {
  return {
    type: BoardNodeType.Board,
    mount(request) {
      return mountEmbeddedEditorSurface(request, (context, viewport) => {
        const { adapters, ...configuration } = options.configuration();
        const { platformInstance } = adapters;
        const documentState = options.resolve(request.reference.resourceId);
        if (!documentState) throw new SearError('Unknown Board resource.', { reference: request.reference });
        const editor = createBoardEditor({
          ...configuration,
          documentState,
          viewport,
          renderOnly: true,
          ancestry: request.ancestry,
          adapters: {
            get platform() { return adapters.platform; },
            ...(platformInstance && { platformInstance }),
            registerEnvironment: (container) => adapters.registerEnvironment?.(container),
            createRenderContext: () => context,
          },
        });
        return {
          resize: (size) => {
            editor.commands.run(ResizeBoardViewportCommand, size);
          },
          destroy: () => editor.destroy(),
        };
      });
    },
  };
}
