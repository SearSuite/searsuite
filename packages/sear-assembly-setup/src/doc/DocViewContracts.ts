import { createDocRegistryRegistrar, DocCommandBus, type DocQueryRegistry } from '@searsuite/sear-assembly-commands';
import { DocCursorManager, SearCoreDoc } from '@searsuite/sear-assembly-core';
import { defineDocRuntimeCapability, DocRuntimeExtensionRegistry } from '@searsuite/sear-assembly-doc';
import { type SessionStateRegistry, type PluginImplementation } from '@searsuite/sear-assembly-plugin';
import { DocLayoutEngine, type DocBlockRenderDebugSnapshot } from '@searsuite/sear-domain-editor';
import { type Container } from '@searsuite/sear-foundation-di';
import { Platform } from '@searsuite/sear-foundation-platform';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import { RenderContext } from '@searsuite/sear-render-context';
import { EventEngine, EventRegistrar, ViewExtensionBase } from '@searsuite/sear-render-event-engine';
import type { DragPlugin } from '@searsuite/sear-render-cursor';
import { ShortcutPlugin, FocusPlugin, ClipboardPlugin, TextInput } from '@searsuite/sear-render-input';
import { TextShaper } from '@searsuite/sear-render-metrics';
import {
  RichTextRunRenderRegistry,
  type NodeProperties,
  type RichTextRunRenderContribution,
} from '@searsuite/sear-render-node';
import { ScrollManager } from '@searsuite/sear-render-scroll';
import { type DocInputBindingRegistryCapability } from './DocViewCapabilities';

/** Render phase reported by virtual document layout instrumentation. */
export type DocVirtualLayoutRenderPhase = 'initial' | 'realtime';

/** Timing summary reported by virtual document layout instrumentation. */
export interface DocVirtualLayoutTimingSummary {
  /** Milliseconds spent preparing the document model. */
  readonly documentModelMs: number;
  /** Milliseconds spent locating the visible range in the height index. */
  readonly viewportRangeMs: number;
  /** Milliseconds spent materializing block layouts. */
  readonly materializeBlocksMs: number;
  /** Milliseconds spent correcting estimates with measured block heights. */
  readonly heightCorrectionMs: number;
  /** Milliseconds spent updating the cached layout snapshot. */
  readonly snapshotCacheMs: number;
  /** Milliseconds spent projecting cursor and selection geometry. */
  readonly cursorSelectionMs: number;
  /** Total elapsed milliseconds for the virtual layout pass. */
  readonly virtualLayoutTotalMs: number;
  /** Whether render preparation processed the complete layout or the viewport alone. */
  readonly renderPrepareMode?: 'full' | 'viewport';
  /** Milliseconds spent preparing the renderer after layout, when measured. */
  readonly renderPrepareMs?: number;
}

/** Virtual layout diagnostics exposed through typed queries and observations. */
export interface DocVirtualLayoutSummary {
  /** Whether the measurement belongs to initial loading or an interactive update. */
  readonly renderPhase?: DocVirtualLayoutRenderPhase;
  /** Elapsed milliseconds for initial loading when recorded. */
  readonly initialLoadMs?: number;
  /** Whether the pass reused the previous document model. */
  readonly model: 'reused' | 'rebuilt';
  /** Number of logical blocks represented by the height index. */
  readonly totalBlocks: number;
  /** First logical block index in the viewport range. */
  readonly rangeStart: number;
  /** Inclusive end of the viewport range, or minus one for an empty index. */
  readonly rangeEnd: number;
  /** Logical block containing the cursor, or null when no cursor is present. */
  readonly cursorBlock: number | null;
  /** Number of blocks projected for this pass, including required off-screen blocks. */
  readonly materializedBlocks: number;
  /** Compact description of the block indexes materialized for diagnostics. */
  readonly materializedIndexes: string;
  /** Number of requested blocks whose cached layout was reused. */
  readonly cacheHits: number;
  /** Number of requested blocks that required new layout work. */
  readonly cacheMisses: number;
  /** Whether measured heights changed the document's height index. */
  readonly heightIndexUpdated: boolean;
  /** Estimated total document height after applying measured corrections. */
  readonly documentHeight: number;
  /** Optional diagnostics from the block renderer. */
  readonly blockRender?: DocBlockRenderDebugSnapshot;
  /** Elapsed times for individual phases of this layout pass. */
  readonly timings: DocVirtualLayoutTimingSummary;
}

/** Listener notified when the virtual layout summary changes. */
export type DocVirtualLayoutSummaryListener = (summary: DocVirtualLayoutSummary) => void;

/** Render-engine surface exposed to Doc plugins. */
export interface DocRenderEngineCapability {
  /** Reads committed state and returns retained nodes for the current viewport. */
  render(pluginKey?: unknown): void;
}

/** Stable host capabilities supplied to a DocView after editor assembly. */
export interface DocViewRuntime {
  /** Editor-local capability registry for presentation extensions. */
  readonly extensions: DocRuntimeExtensionRegistry;
  /** Platform adapter for timers, resize observation, and diagnostics. */
  readonly platform: Platform;
  /** Command bus exposed by the document editor instance. */
  readonly commands: DocCommandBus;
  /** Typed query registry for read-only document projections. */
  readonly queries: DocQueryRegistry;
  /** Typed state and event observations owned by this editor instance. */
  readonly observations: ObservationRegistry;
  /** Text shaper used by document layout and rendering. */
  readonly textShaper: TextShaper;
  /** Document render services and visible context. */
  readonly render: {
    /** Render engine that schedules full or partial document redraws. */
    readonly engine: DocRenderEngineCapability;
    /** Visible render context selected by the host. */
    readonly context: RenderContext;
  };
  /** Event and hit-test services used by document interactions. */
  readonly events: {
    /** Event engine that dispatches normalized host events with hit targets. */
    readonly engine: EventEngine<NodeProperties>;
    /** Event registrar selected by the host adapter. */
    readonly registrar: EventRegistrar;
  };
  /** Host input adapters used by document editing commands. */
  readonly input: {
    /** Text input adapter for printable text, paste/cut, and IME composition. */
    readonly text: TextInput;
    /** Keyboard router for action keys. */
    readonly shortcuts: ShortcutPlugin;
    readonly focus: FocusPlugin;
    readonly clipboard: ClipboardPlugin;
    /** Host-wide pointer capture adapter using render-root view coordinates. */
    readonly drag: DragPlugin;
  };
  /** Scroll state shared by document layout and rendering. */
  readonly scroll: {
    /** Scroll manager for the visible document viewport. */
    readonly manager: ScrollManager;
  };
  /** Presentation geometry owned by this visual editor. */
  readonly layout: {
    readonly core: SearCoreDoc;
    readonly engine: DocLayoutEngine;
    readonly cursor: DocCursorManager;
  };
}

/** Document runtime capabilities registered by the default assembly root. */
export const DocViewCapability = {
  TextShaper: defineDocRuntimeCapability<TextShaper>('doc.runtime.textShaper'),
  Render: defineDocRuntimeCapability<DocViewRuntime['render']>('doc.runtime.render'),
  Events: defineDocRuntimeCapability<DocViewRuntime['events']>('doc.runtime.events'),
  Input: defineDocRuntimeCapability<DocViewRuntime['input']>('doc.runtime.input'),
  Scroll: defineDocRuntimeCapability<DocViewRuntime['scroll']>('doc.runtime.scroll'),
} as const;

/** Services available while createDocEditor() registers document plugins. */
export interface DocViewServiceContext {
  /** DI container used by the document assembly root. */
  readonly container: Container;
}

/** Typed public services available before createDocEditor() starts Core. */
export interface DocViewSetupContext {
  /** DI container used by the document assembly root. */
  readonly container: Container;
  /** Runtime services available to document plugins. */
  readonly runtime: DocViewRuntime;
}

/** Services available while a Doc plugin registers keyboard bindings. */
export interface DocKeyboardHandlerRegistrationContext {
  /** Aggregates plugin-owned keyboard handlers for the host adapter. */
  readonly bindings: DocInputBindingRegistryCapability;
  /** Executes semantic editor commands from keyboard handlers. */
  readonly commands: DocCommandBus;
}

/** Document setup capabilities plus the Core created by createDocEditor(). */
export interface DocViewRuntimeContext extends DocViewSetupContext {
  /** Core document runtime. */
  readonly core: SearCoreDoc;
}

/** Convenience base class for a Plugin targeting createDocEditor(). */
export abstract class DocView extends ViewExtensionBase<SearCoreDoc, NodeProperties> {
  /** Registers editor-local dependencies before this contribution is constructed. */
  public static registerServices?(context: DocViewServiceContext): void;
  /** Registers typed commands; subsequent mutations run through the owning command bus. */
  public registerCommands?(commands: DocCommandBus): void;
  /** Registers presentation-owned read projections. */
  public registerQueries?(queries: DocQueryRegistry): void;
  /** Registers presentation-owned subscriptions. */
  public registerObservations?(observations: ObservationRegistry): void;
  /** Registers local presentation restoration independently of document state. */
  public registerSessionState?(registry: SessionStateRegistry): void;
  /** Publishes explicit presentation capabilities. */
  public registerCapabilities?(registry: DocRuntimeExtensionRegistry): void;
  /** Registers native shortcuts and returns ownership of their disposal to the host. */
  public registerKeyboardHandlers?(context: DocKeyboardHandlerRegistrationContext): void;
  /** Maps semantic inline styles to drawing contributions in this view. */
  public registerInlineStyleRenderers?(registry: RichTextRunRenderRegistry): void;
  /** Connects editor-local capabilities during assembly before startup. */
  public configure?(context: DocViewSetupContext): void;
  /** Completes setup after command, query and observation registrations are available. */
  public initialize?(context: DocViewRuntimeContext): void;
  /** Starts lifecycle-owned subscriptions after initialization succeeds. */
  public start?(context: DocViewRuntimeContext): void;
  /** Releases this presentation and its native listeners without changing document state. */
  public destroyView?(): void;
}

/** Injectable DocView class accepted by createDocEditor(). */
export type DocViewImplementation<TPlugin extends DocView> = PluginImplementation<TPlugin>;

/** Registers every keyboard binding contributed by document plugins. */
export function registerDocPluginKeyboardHandlers(
  plugins: readonly unknown[],
  context: DocKeyboardHandlerRegistrationContext,
): () => void {
  const unregisterHandlers: Array<() => void> = [];
  const registrar: DocKeyboardHandlerRegistrationContext = {
    commands: context.commands,
    bindings: createDocKeyboardBindingRegistrationRecorder(context.bindings, unregisterHandlers),
  };
  try {
    plugins.forEach(function registerDocPluginKeyboardHandler(plugin) {
      if (hasPluginKeyboardHandlerRegistrar(plugin)) plugin.registerKeyboardHandlers(registrar);
    });
  } catch (error) {
    unregisterRecordedKeyboardHandlers(unregisterHandlers);
    throw error;
  }
  return function unregisterDocPluginKeyboardHandlers(): void {
    unregisterRecordedKeyboardHandlers(unregisterHandlers);
  };
}

/** Registers every rich-text run renderer contributed by document plugins. */
export function registerDocPluginInlineStyleRenderers(
  plugins: readonly unknown[],
  registry: RichTextRunRenderRegistry,
): () => void {
  const unregisterContributions: Array<() => void> = [];
  const registrar = createDocInlineStyleRenderRegistrationRecorder(registry, unregisterContributions);
  try {
    plugins.forEach(function registerDocPluginInlineStyleRenderer(plugin) {
      if (hasDocInlineStyleRenderRegistrar(plugin)) plugin.registerInlineStyleRenderers(registrar);
    });
  } catch (error) {
    unregisterRecordedDocInlineStyleRenderers(unregisterContributions);
    throw error;
  }
  return function unregisterDocPluginInlineStyleRenderers(): void {
    unregisterRecordedDocInlineStyleRenderers(unregisterContributions);
  };
}

interface DocKeyboardHandlerRegistrar {
  /** Registers native shortcuts and returns ownership of their disposal to the host. */
  registerKeyboardHandlers(context: DocKeyboardHandlerRegistrationContext): void;
}

function hasPluginKeyboardHandlerRegistrar(plugin: unknown): plugin is DocKeyboardHandlerRegistrar {
  return (
    typeof (
      plugin as {
        /** Registers native shortcuts and returns ownership of their disposal to the host. */
        registerKeyboardHandlers?: unknown;
      }
    ).registerKeyboardHandlers === 'function'
  );
}

interface DocInlineStyleRenderRegistrar {
  /** Maps semantic inline styles to drawing contributions in this view. */
  registerInlineStyleRenderers(registry: RichTextRunRenderRegistry): void;
}

function hasDocInlineStyleRenderRegistrar(plugin: unknown): plugin is DocInlineStyleRenderRegistrar {
  return (
    typeof (
      plugin as {
        /** Maps semantic inline styles to drawing contributions in this view. */
        registerInlineStyleRenderers?: unknown;
      }
    ).registerInlineStyleRenderers === 'function'
  );
}

function createDocInlineStyleRenderRegistrationRecorder(
  registry: RichTextRunRenderRegistry,
  unregisterContributions: Array<() => void>,
): RichTextRunRenderRegistry {
  return createDocRegistryRegistrar(registry, (contribution: RichTextRunRenderContribution) => {
    const unregister = registry.register(contribution);
    unregisterContributions.push(unregister);
    return unregister;
  });
}


function createDocKeyboardBindingRegistrationRecorder(
  bindings: DocInputBindingRegistryCapability,
  unregisterHandlers: Array<() => void>,
): DocInputBindingRegistryCapability {
  return {
    registerTextHandlers: bindings.registerTextHandlers.bind(bindings),
    /** Registers native shortcuts and returns ownership of their disposal to the host. */
    registerKeyboardHandlers(handlers, options): () => void {
      const unregister = bindings.registerKeyboardHandlers(handlers, options);
      unregisterHandlers.push(unregister);
      return unregister;
    },
  };
}

function unregisterRecordedKeyboardHandlers(unregisterHandlers: Array<() => void>): void {
  for (let index = unregisterHandlers.length - 1; index >= 0; index--) unregisterHandlers[index]();
  unregisterHandlers.length = 0;
}

function unregisterRecordedDocInlineStyleRenderers(unregisterContributions: Array<() => void>): void {
  for (let index = unregisterContributions.length - 1; index >= 0; index--) unregisterContributions[index]();
  unregisterContributions.length = 0;
}
