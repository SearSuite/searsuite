import type { UserInteractionService } from '@searsuite/sear-foundation-user-interaction';
import type { TextPresentationAdapters } from '../PresentationInfrastructure';
import type { PresentationPluginOptions, EditorCollaborationChannel } from '@searsuite/sear-assembly-plugin';
import { type DocEditor } from '@searsuite/sear-assembly-commands';
import { type DocConfig, type IncrementalRenderPolicyLimitsConfig } from '@searsuite/sear-assembly-config';
import { type DocPlugin, type DocPluginImplementation } from '@searsuite/sear-assembly-doc';
import { type DocDocumentState, type DocSessionState } from '@searsuite/sear-assembly-doc-kernel';
import { Platform, type PlatformBinding } from '@searsuite/sear-foundation-platform';
import { type EmbeddedEditorReference, RenderContext } from '@searsuite/sear-render-context';
import { type EventRegistrar } from '@searsuite/sear-render-event-engine';
import { type TextShaper } from '@searsuite/sear-render-metrics';
import { Scroller } from '@searsuite/sear-render-scroll';
import { type DocView, type DocViewImplementation } from './DocViewContracts';

/** Constructor contract for DI-registered adapter implementations. */
export type InjectableImplementation<T> = new (...args: never[]) => T;

/** Viewport dimensions: host-view units for host input, logical units in prepared layouts. */
export interface DocEditorViewport {
  /** Viewport width in the caller's coordinate space. */
  width: number;
  /** Viewport height in the caller's coordinate space. */
  height: number;
  /** Optional target raster density for a host-managed viewport resize. */
  rasterScale?: number;
}

/** Rectangle used for document text layout and rendering. */
export interface DocEditorContentRect extends DocEditorViewport {
  /** Logical left edge inside the document surface. */
  x: number;
  /** Logical top edge inside the document surface. */
  y: number;
}

export type { DocDocumentState, DocEditorChange, DocSessionState } from '@searsuite/sear-assembly-doc-kernel';

/** Platform-specific services required to assemble a standalone document editor. */
export interface DocEditorAdapters extends TextPresentationAdapters, PlatformBinding {
  /** Optional host feedback for rejected edits, including incompatible merged ranges. */
  userInteraction?: InjectableImplementation<UserInteractionService>;
  /** Creates the visible render context used by the document editor. */
  createRenderContext(platform: Platform): RenderContext;
  /** Optional text-shaping adapter; omission uses render-context measurements. */
  createTextShaper?(renderContext: RenderContext): TextShaper;
  /** Optional host scroller adapter for wheel/touch viewport scrolling. */
  scroller?: InjectableImplementation<Scroller>;
  /** Host event registrar selected explicitly by the visual host. */
  eventRegistrar: InjectableImplementation<EventRegistrar>;
}

/** Configuration for assembling a standalone rich-document editor. */
export interface DocEditorConfiguration extends PresentationPluginOptions {
  /** Parent resource chain used to reject cycles in nested presentations. */
  readonly ancestry?: readonly EmbeddedEditorReference[];
  /** Mounts only drawing views and leaves native input and viewport observation to the embedding host. */
  renderOnly?: boolean;
  /** Initial viewport size; defaults to 800 by 600 when the host cannot know it yet. */
  viewport?: DocEditorViewport;
  /** Platform adapters supplied by the host application. */
  adapters: DocEditorAdapters;
  /** Initial document-owned state. */
  documentState: DocDocumentState;
  /** Optional editor-local state restored during an in-memory remount. */
  sessionState?: DocSessionState;
  /** Opt into OT synchronization with a host-owned resource channel. */
  collaboration?: EditorCollaborationChannel;
  /** Raster scale used to initialize and resize the render context. */
  devicePixelRatio?: number;
  /** Default font size applied when measuring and rendering document text. */
  fontSize?: number;
  /** Default font family and fallback list applied to document text. */
  fontFamily?: string;
  /** Default line-height multiplier applied to paragraphs without an explicit override. */
  lineHeightMultiplier?: number;
  /** Default spacing after non-final paragraphs. */
  paragraphSpacingAfter?: number;
  /** Guardrails used when deciding whether document block raster reuse should run for a frame. */
  incrementalRenderPolicyLimits?: IncrementalRenderPolicyLimitsConfig;
  /** Vertical positioning used by standalone document layout; defaults to top. */
  verticalAlign?: DocConfig['docVerticalAlign'];
  /**
   * Resolves the editable content rectangle from the current logical viewport after display zoom.
   * Hosts use this to add page margins, rulers, or chrome without changing core document layout.
   */
  contentRect?(viewport: DocEditorViewport): DocEditorContentRect;
  /** Called once the editor object has been assembled and initial content rendered. */
  onCreated?(editor: DocEditor): void;
  /** Default document feature plugins; pass false to assemble only custom plugins. */
  defaultPlugins?: readonly DocPluginImplementation<DocPlugin<unknown>>[] | false;
  /** Document plugins installed after the default editing and rendering features. */
  plugins?: DocPluginImplementation<DocPlugin<unknown>>[];
  /** Presentation extensions selected independently of state plugins. */
  defaultViews?: readonly DocViewImplementation<DocView>[] | false;
  /** Additional presentation features resolved alongside the selected default views. */
  viewExtensions?: readonly DocViewImplementation<DocView>[];
}

export { type DocEditor } from '@searsuite/sear-assembly-commands';
