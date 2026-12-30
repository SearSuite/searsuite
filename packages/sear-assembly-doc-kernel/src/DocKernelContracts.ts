import { type DocEditor } from '@searsuite/sear-assembly-commands';
import { type DocPlugin, type DocPluginImplementation } from '@searsuite/sear-assembly-doc';
import { type SessionStateSnapshot, type EditorCollaborationChannel } from '@searsuite/sear-assembly-plugin';
import { type RichDocNode } from '@searsuite/sear-domain-doc';
import { type Container } from '@searsuite/sear-foundation-di';
import { type Platform } from '@searsuite/sear-foundation-platform';

/** Persisted document content, independent of layout and local input sessions. */
export interface DocDocumentState {
  /** Top-level nodes in document order, including plugin-defined blocks. */
  readonly document: RichDocNode[];
}

/** Detached committed document projection available to every host. */
export interface DocEditorChange {
  /** Committed rich document tree, detached from the kernel. */
  readonly document: RichDocNode[];
  /** Plain-text projection of the same document revision. */
  readonly text: string;
}

/** Opaque local plugin state captured for in-memory remounts. */
export type DocSessionState = SessionStateSnapshot;

/** Host services required by document business state and plugin lifecycles. */
export interface DocRuntimeAdapters {
  /** Implementation of the platform services used by this document. */
  readonly platform: new (...args: never[]) => Platform;
  /** Bind host dependencies to the editor container before features resolve them. */
  registerEnvironment?(container: Container): void;
}

/** Inputs for a document runtime requiring no renderer, font measurement or input adapter. */
export interface DocKernelConfiguration {
  /** Host bindings required for business operations in this environment. */
  readonly adapters: DocRuntimeAdapters;
  /** Initial document contents, independent of local editing state. */
  readonly documentState: DocDocumentState;
  /** Optional in-memory plugin state from an earlier mount. */
  readonly sessionState?: DocSessionState;
  /** Opt into OT synchronization with a host-owned resource channel. */
  readonly collaboration?: EditorCollaborationChannel;
  /** Replace the default feature set, or pass false to omit default features. */
  readonly defaultPlugins?: readonly DocPluginImplementation<DocPlugin<unknown>>[] | false;
  /** Additional feature constructors installed in the document container. */
  readonly plugins?: readonly DocPluginImplementation<DocPlugin<unknown>>[];
  /** Receive the assembled editor through its public business interface. */
  onCreated?(editor: DocEditor): void;
}

export { type DocEditor } from '@searsuite/sear-assembly-commands';
