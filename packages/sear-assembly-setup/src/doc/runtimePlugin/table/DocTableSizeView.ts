import { I18nPlugin, ThemePlugin } from '@searsuite/sear-render';
import { defineDocCommand, type DocCommandBus } from '@searsuite/sear-assembly-commands';
import {
  constrainDocTableGridSize,
  ReadDocTableGridSizeQuery,
  PreviewDocTableGridQuery,
  ResizeDocTableGridCommand,
  type DocTableGridSize,
  type DocTableGridSizeBounds,
} from '@searsuite/sear-assembly-doc';
import { ReadDocCommittedStateQuery } from '@searsuite/sear-assembly-doc-kernel';
import { Pipeline, PluginKey } from '@searsuite/sear-assembly-plugin';
import {
  DocTableNodeType,
  getPrimaryDocSelection,
  isDocTableSelection,
  isDocTextSelection,
  type RichDocNode,
} from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { PlatformEventName } from '@searsuite/sear-foundation-platform';
import {
  CoordinateTransformer,
  type CoordinatePoint,
} from '@searsuite/sear-render-context';
import { CursorPlugin, CursorToken, PointerPlugin, dragThresholdReached, registerPointerTarget } from '@searsuite/sear-render-cursor';
import { EditorShortcutScope, type PointerCapturePoint } from '@searsuite/sear-render-input';
import { CircleNode, FixBoxNode, IconNode, LabelNode, type NodeProperties, type RenderNode, ViewportOverlayNode } from '@searsuite/sear-render-node';
import { DocViewRuntimeCapability, type DocPointerInput } from '../../DocViewCapabilities';
import {
  DocView,
  type DocViewRuntime,
  type DocViewSetupContext,
  type DocKeyboardHandlerRegistrationContext,
} from '../../DocViewContracts';
import { addDocPointerStartCapture } from '../../DocRootEventListeners';
import { tableSizeAtDelta } from './DocTableSizeGeometry';
import { type DocTableGridGeometry } from './DocTableViewProtocol';

import { DocInputBindingRegistry } from '../../DocInputBindingRegistry';
import { DocBlockLayoutRegistry } from '../../DocBlockLayoutRegistry';
import { readDocBlockMoveProjection } from '../blockInteraction/DocBlockMovePreview';
import { DocLayoutProjectionKey } from '../../DocViewKeys';

const refreshTableSize = defineDocCommand<{ readonly reflow: boolean } | void>('doc.table.sizeView.refresh');
const projectTableSize = defineDocCommand<{
  readonly index: number;
  readonly source: RichDocNode;
  readonly preview: RichDocNode | null;
  readonly render: boolean;
}>('doc.table.sizeView.project');
enum TableSizeGesturePhase {
  Begin = 'begin',
  Update = 'update',
  Release = 'release',
  Cancel = 'cancel',
  Tick = 'tick',
}
type TableSizeGestureInput =
  | { readonly phase: TableSizeGesturePhase.Begin | TableSizeGesturePhase.Update | TableSizeGesturePhase.Release; readonly point: PointerCapturePoint }
  | { readonly phase: TableSizeGesturePhase.Cancel | TableSizeGesturePhase.Tick };
const handleTableSizeGesture = defineDocCommand<TableSizeGestureInput>('doc.table.sizeView.gesture');
const handleRadius = 9;
const handleGap = 3;

enum GridHandle {
  Rows,
  Columns,
  Both,
}
const handleCursor = {
  [GridHandle.Rows]: CursorToken.RowResize,
  [GridHandle.Columns]: CursorToken.ColumnResize,
  [GridHandle.Both]: CursorToken.DiagonalResizeNWSE,
};
interface Handle {
  readonly type: GridHandle;
  readonly center: CoordinatePoint;
}
interface Frame {
  readonly table: RichDocNode;
  readonly index: number;
  readonly origin: CoordinatePoint;
  readonly geometry: DocTableGridGeometry;
  readonly bottom: number;
}
interface Drag {
  readonly frame: Frame;
  readonly bounds: DocTableGridSizeBounds;
  readonly handle: GridHandle;
  readonly start: CoordinatePoint;
  readonly startView: CoordinatePoint;
  readonly handleCenter: CoordinatePoint;
  preview: boolean;
  point: CoordinatePoint;
  size: DocTableGridSize;
  moved: boolean;
  edgeRows: number;
  edgeColumns: number;
  lastEvent: PointerCapturePoint;
}

/** One table-size interaction for native and Sheet-rendered Doc tables. */
@Injectable()
export class DocTableSizeView extends DocView {
  public static readonly symbol = Symbol.for('DocTableSizeView');
  // The content renderer mounts embedded table sessions before this overlay reads them.
  public readonly depth = 1;
  #runtime: DocViewRuntime | undefined;
  #coordinates: CoordinateTransformer | undefined;
  #layouts: DocBlockLayoutRegistry | undefined;
  #targets: PointerPlugin | undefined;
  #theme!: ThemePlugin;
  #i18n!: I18nPlugin;
  #disposers: (() => void)[] = [];
  #stopCapture: (() => void) | undefined;
  #edgeTimer: number | undefined;
  #drag: Drag | undefined;
  #hover: GridHandle | undefined;
  #suppressClick = false;

  public constructor() {
    super(new PluginKey('DocTableSizeView'));
  }

  public configure({ container, runtime }: DocViewSetupContext): void {
    this.#runtime = runtime;
    this.#theme = container.resolve(ThemePlugin.symbol);
    this.#i18n = container.resolve(I18nPlugin.symbol);
    this.#disposers.push(
      this.#theme.register({ key: this.key.key, priority: 0, tokens: {
        'table.handle': '#3267fa', 'table.handle.surface': '#ffffff', 'table.handle.stroke': '#bfc5ce',
      } }),
      this.#i18n.register({ key: this.key.key, priority: 0, messages: {
        en: { 'doc.table.size': '{rows} rows × {columns} cols' },
        zh: { 'doc.table.size': '{rows} 行 × {columns} 列' },
      } }),
    );
    this.#coordinates = container.resolve(CoordinateTransformer.symbol);
    this.#layouts = container.resolve(DocBlockLayoutRegistry.symbol);
    if (runtime.events.engine.inputEnabled !== false && runtime.commands.has(ResizeDocTableGridCommand)) {
      this.#targets = container.resolve<PointerPlugin>(PointerPlugin.symbol);
      this.#disposers.push(
        registerPointerTarget(this.#targets, container.resolve<CursorPlugin>(CursorPlugin.symbol), {
          key: this.key.key,
          priority: 200,
          hit: (view) => this.#hit(this.#frame(), view)?.type,
          token: (type) => handleCursor[type],
        }),
        runtime.extensions.register(
          DocViewRuntimeCapability.TableChromeFooter,
          () => (2 * handleRadius + 2 * handleGap) / runtime.render.context.getViewScale(),
        ),
      );
    }
  }

  public registerCommands(commands: DocCommandBus): void {
    commands.register(handleTableSizeGesture, (input) => ({
      id: handleTableSizeGesture.id,
      execute: () => {
        switch (input.phase) {
          case TableSizeGesturePhase.Begin: this.#begin(input.point); break;
          case TableSizeGesturePhase.Update: this.#move(input.point); break;
          case TableSizeGesturePhase.Release: this.#release(input.point); break;
          case TableSizeGesturePhase.Cancel: this.#cancel(); break;
          case TableSizeGesturePhase.Tick: this.#tick(); break;
        }
        return { pipeline: Pipeline.fromInvalidation(handleTableSizeGesture.id, this.key) };
      },
    }));
    commands.register(refreshTableSize, (input) => ({
      id: refreshTableSize.id,
      execute: () => ({
        pipeline: Pipeline.fromInvalidation(refreshTableSize.id, input?.reflow ? DocLayoutProjectionKey : this.key),
      }),
    }));
    commands.register(projectTableSize, (input) => ({
      id: projectTableSize.id,
      execute: () => {
        const pipeline = new Pipeline(projectTableSize.id).addLocalAction(projectTableSize.id, () =>
          this.#layouts?.setBlockPreview(input.index, input.source, input.preview),
        );
        if (input.render) pipeline.invalidate(projectTableSize.id, DocLayoutProjectionKey);
        return { pipeline };
      },
    }));
  }

  public registerKeyboardHandlers({ bindings }: DocKeyboardHandlerRegistrationContext): void {
    bindings.registerKeyboardHandlers(
      {
        onEscape: () => {
          if (!this.#drag) return false;
          this.#dispatch({ phase: TableSizeGesturePhase.Cancel });
          return true;
        },
      },
      { scope: EditorShortcutScope, priority: 300 },
    );
  }

  public start({ container }: DocViewSetupContext): void {
    const runtime = this.#runtime;
    if (!runtime || runtime.events.engine.inputEnabled === false || !runtime.commands.has(ResizeDocTableGridCommand))
      return;
    const root = runtime.render.context.getRoot();
    this.#disposers.push(
      runtime.commands.subscribe((event) => {
        if (this.#drag && (event.result?.execution.operationCount ?? 0) > 0
          && !this.#isCurrent(this.#drag)) this.#dispatch({ phase: TableSizeGesturePhase.Cancel });
      }),
      addDocPointerStartCapture(runtime.platform, root, (pointer) => this.#start(pointer)),
      container.resolve<DocInputBindingRegistry>(DocInputBindingRegistry.symbol).registerSurfacePointer(
        (name, pointer, view) => this.#pointer(name, pointer, view),
        () => {
          if (!this.#drag) this.#setHover(undefined);
        },
      ),
    );
  }

  #frame(): Frame | undefined {
    const runtime = this.#runtime;
    const layout = runtime?.layout.core.getDocRenderLayoutState();
    if (!runtime || !layout || !runtime.commands.has(ResizeDocTableGridCommand)) return undefined;
    const { document, selection } = runtime.queries.run(ReadDocCommittedStateQuery, undefined);
    const primary = selection.selections.length === 1 && getPrimaryDocSelection(selection);
    if (!primary) return undefined;
    const index =
      isDocTableSelection(primary) && primary.tablePath.length === 1
        ? primary.tablePath[0]
        : isDocTextSelection(primary) &&
          !primary.draft &&
          primary.head.path.length >= 3 &&
          primary.anchor.path.length >= 3 &&
          primary.anchor.path[0] === primary.head.path[0]
        ? primary.head.path[0]
        : undefined;
    if (index === undefined) return undefined;
    const table = document[index];
    if (table?.type !== DocTableNodeType.Table) return undefined;
    const block = layout.visibleBlocks.find((item) => item.index === index);
    const geometry = block && runtime.extensions.get(DocViewRuntimeCapability.TableGridGeometry)?.(table, block);
    if (!block || !geometry || !geometry.rows.count || !geometry.columns.count) return undefined;
    const origin = { x: layout.documentRect.x, y: layout.documentRect.y + block.rect.y };
    return {
      table,
      index,
      origin,
      geometry,
      bottom: origin.y + geometry.blockHeight,
    };
  }

  #handles(frame: Frame): Handle[] {
    const scale = this.#runtime!.render.context.getViewScale();
    const inset = (handleRadius + handleGap) / scale;
    const viewport = this.#coordinates!.getVisibleWorldRect();
    const { origin, geometry } = frame;
    const right = Math.min(
      origin.x + geometry.body.x + geometry.body.width + inset,
      viewport.x + viewport.width - inset,
    );
    const left = Math.max(origin.x + geometry.rowHandleX, viewport.x + inset);
    const bottom = frame.bottom + inset;
    return [
      { type: GridHandle.Rows, center: { x: left, y: bottom } },
      { type: GridHandle.Columns, center: { x: right, y: origin.y + geometry.columnHandleY } },
      { type: GridHandle.Both, center: { x: right, y: bottom } },
    ].filter(({ center }) => center.y >= viewport.y && center.y <= viewport.y + viewport.height && right > left);
  }

  #viewPoint(pointer: DocPointerInput): CoordinatePoint {
    const runtime = this.#runtime!;
    const offset = runtime.platform.readViewOffset(runtime.render.context.getRoot());
    return { x: pointer.viewX - offset.x, y: pointer.viewY - offset.y };
  }

  #hit(frame: Frame | undefined, view: CoordinatePoint): Handle | undefined {
    if (!frame) return undefined;
    const coordinates = this.#coordinates!;
    return this.#handles(frame).find(({ center }) => {
      const point = coordinates.worldToView(center);
      return Math.hypot(point.x - view.x, point.y - view.y) <= handleRadius + 2;
    });
  }

  #start(pointer: DocPointerInput): void {
    this.#suppressClick = false;
    if ((pointer.button ?? 0) !== 0 || this.#drag) return;
    const runtime = this.#runtime!;
    const view = this.#viewPoint(pointer);
    if (this.#targets?.hit(view)?.key !== this.key.key) return;
    const frame = this.#frame();
    if (!frame) return;
    const bounds = runtime.queries.run(ReadDocTableGridSizeQuery, { tableIndex: frame.index });
    if (!bounds || bounds.rows !== frame.geometry.rows.count || bounds.columns !== frame.geometry.columns.count) return;
    this.#claim(pointer);
    this.#dispatch({ phase: TableSizeGesturePhase.Begin, point: { view, altKey: pointer.altKey === true } });
  }

  #dispatch(input: TableSizeGestureInput): void {
    this.#runtime?.commands.run(handleTableSizeGesture, input);
  }

  #begin(event: PointerCapturePoint): void {
    const runtime = this.#runtime!;
    const view = event.view;
    const frame = this.#frame();
    const handle = this.#hit(frame, view);
    if (!frame || !handle || this.#drag) return;
    const bounds = runtime.queries.run(ReadDocTableGridSizeQuery, { tableIndex: frame.index });
    if (!bounds || bounds.rows !== frame.geometry.rows.count || bounds.columns !== frame.geometry.columns.count) return;
    const start = this.#coordinates!.viewToWorld(view);
    this.#drag = {
      frame,
      bounds,
      handle: handle.type,
      start,
      startView: { ...view },
      handleCenter: handle.center,
      preview: false,
      point: start,
      size: { rows: bounds.rows, columns: bounds.columns },
      moved: false,
      edgeRows: 0,
      edgeColumns: 0,
      lastEvent: { ...event, view: { ...event.view } },
    };
    this.#setHover(handle.type, false);
    this.#stopCapture = runtime.input.drag.start({
      owner: this.key.key,
      cursor: { priority: 300, token: handleCursor[handle.type] },
      onMove: (point) => this.#dispatch({ phase: TableSizeGesturePhase.Update, point }),
      onRelease: (point) => this.#dispatch({ phase: TableSizeGesturePhase.Release, point }),
      onCancel: () => this.#dispatch({ phase: TableSizeGesturePhase.Cancel }),
    });
    runtime.input.text.refocus();
    this.#refresh();
  }

  #pointer(name: string, pointer: DocPointerInput, view: CoordinatePoint): void {
    // Root capture handlers own gestures within the editor. Host-wide capture covers movement outside it.
    if (this.#drag && (name === PlatformEventName.MouseMove || name === PlatformEventName.MouseUp)) {
      this.#claim(pointer);
      const event = { view, altKey: pointer.altKey === true };
      this.#dispatch({ phase: name === PlatformEventName.MouseUp ? TableSizeGesturePhase.Release : TableSizeGesturePhase.Update, point: event });
      return;
    }
    if (this.#suppressClick && (name === PlatformEventName.Click || name === PlatformEventName.DoubleClick)) {
      this.#claim(pointer);
      return;
    }
    if (name !== PlatformEventName.MouseMove) return;
    const target = this.#targets?.current;
    this.#setHover(target?.key === this.key.key ? target.value as GridHandle : undefined);
  }

  #claim(pointer: DocPointerInput): void {
    pointer.preventDefault();
    pointer.stopImmediatePropagation?.();
  }

  #setHover(type: GridHandle | undefined, render = true): void {
    if (type === this.#hover) return;
    this.#hover = type;
    if (render) this.#refresh();
  }

  #isCurrent(drag: Drag): boolean {
    const runtime = this.#runtime!;
    return runtime.queries.run(ReadDocCommittedStateQuery, undefined).document[drag.frame.index] === drag.frame.table;
  }

  #move(event: PointerCapturePoint, render = true): void {
    const drag = this.#drag;
    if (!drag) return;
    if (!this.#isCurrent(drag)) {
      this.#cancel();
      return;
    }
    drag.lastEvent = { ...event, view: { ...event.view } };
    drag.point = this.#coordinates!.viewToWorld(event.view);
    drag.moved ||= dragThresholdReached(drag.startView, event.view, 3);
    const { bounds, frame, handle, point, start } = drag;
    const requested = {
      rows:
        handle === GridHandle.Columns
          ? bounds.rows
          : tableSizeAtDelta(
              frame.geometry.rows,
              point.y - start.y + drag.edgeRows * Math.max(1, frame.geometry.rows.defaultSize),
            ),
      columns:
        handle === GridHandle.Rows
          ? bounds.columns
          : tableSizeAtDelta(
              frame.geometry.columns,
              point.x - start.x + drag.edgeColumns * Math.max(1, frame.geometry.columns.defaultSize),
            ),
    };
    const next = constrainDocTableGridSize(requested, bounds, event.altKey === true);
    const changed = next.rows !== drag.size.rows || next.columns !== drag.size.columns;
    drag.size = next;
    if (render) {
      this.#updateEdgeTimer(drag);
      if (changed) {
        const preview = this.#runtime!.queries.run(PreviewDocTableGridQuery, {
          table: frame.table,
          tableIndex: frame.index,
          ...next,
          defaultColumnWidth: frame.geometry.columns.defaultSize,
          allowDiscardContent: event.altKey === true,
        });
        const shouldReflow = drag.preview || !!preview;
        drag.preview = !!preview;
        if (shouldReflow) {
          this.#runtime!.commands.run(projectTableSize, {
            index: frame.index,
            source: frame.table,
            preview,
            render: true,
          });
          return;
        }
      }
      this.#refresh();
    }
  }

  #edgeDirections(drag: Drag) {
    const viewport = this.#coordinates!.getVisibleWorldRect();
    const bottomRight = this.#coordinates!.worldToView({
      x: viewport.x + viewport.width,
      y: viewport.y + viewport.height,
    });
    const point = drag.lastEvent.view;
    return {
      rows: drag.handle !== GridHandle.Columns && point.y > drag.startView.y + 3 && point.y >= bottomRight.y - 12,
      columns: drag.handle !== GridHandle.Rows && point.x > drag.startView.x + 3 && point.x >= bottomRight.x - 12,
    };
  }

  #updateEdgeTimer(drag: Drag): void {
    const directions = this.#edgeDirections(drag);
    if (!directions.rows && !directions.columns) {
      this.#stopEdgeTimer();
      return;
    }
    if (this.#edgeTimer !== undefined) return;
    // A table spanning the text width leaves little physical space to drag its right edge.
    // Holding the pointer at the viewport boundary continues the preview one cell at a time.
    this.#edgeTimer = this.#runtime!.platform.setInterval(() => {
      if (this.#drag !== drag) {
        this.#stopEdgeTimer();
        return;
      }
      this.#dispatch({ phase: TableSizeGesturePhase.Tick });
    }, 160);
  }

  #tick(): void {
    const drag = this.#drag;
    if (!drag) return;
    const edge = this.#edgeDirections(drag);
    if (edge.rows) drag.edgeRows++;
    if (edge.columns) drag.edgeColumns++;
    this.#move(drag.lastEvent);
  }

  #stopEdgeTimer(): void {
    if (this.#edgeTimer === undefined) return;
    this.#runtime?.platform.clearInterval(this.#edgeTimer);
    this.#edgeTimer = undefined;
  }

  #release(event: PointerCapturePoint): void {
    const drag = this.#drag;
    if (!drag) return;
    // Re-evaluate at the actual release, even when Option changed after the last movement.
    this.#move(event, false);
    if (this.#drag !== drag) return;
    const size =
      !drag.moved && drag.handle !== GridHandle.Both
        ? {
            rows: drag.bounds.rows + (drag.handle === GridHandle.Rows ? 1 : 0),
            columns: drag.bounds.columns + (drag.handle === GridHandle.Columns ? 1 : 0),
          }
        : drag.size;
    this.#suppressClick = true;
    this.#clearDrag();
    if (drag.preview)
      this.#runtime!.commands.run(projectTableSize, {
        index: drag.frame.index,
        source: drag.frame.table,
        preview: null,
        render: false,
      });
    const result = this.#runtime!.commands.run(ResizeDocTableGridCommand, {
      table: drag.frame.table,
      tableIndex: drag.frame.index,
      ...size,
      defaultColumnWidth: drag.frame.geometry.columns.defaultSize,
      allowDiscardContent: event.altKey === true,
    });
    this.#refresh(drag.preview && !result.applied);
  }

  #clearDrag(): void {
    this.#drag = undefined;
    this.#stopEdgeTimer();
    this.#stopCapture?.();
    this.#stopCapture = undefined;
    this.#setHover(undefined, false);
  }
  #cancel(): void {
    const drag = this.#drag;
    if (drag) this.#suppressClick = true;
    this.#clearDrag();
    if (drag?.preview)
      this.#runtime!.commands.run(projectTableSize, {
        index: drag.frame.index,
        source: drag.frame.table,
        preview: null,
        render: true,
      });
    else this.#refresh();
  }
  #refresh(reflow = false): void {
    const commands = this.#runtime?.commands;
    if (commands && (!commands.isExecuting() || reflow)) commands.run(refreshTableSize, { reflow });
  }

  public render(): ViewportOverlayNode[] {
    const runtime = this.#runtime;
    if (!runtime || runtime.events.engine.inputEnabled === false || readDocBlockMoveProjection(runtime.queries)) return [];
    const frame = this.#frame();
    if (!frame) {
      this.#setHover(undefined, false);
      return [];
    }
    let handles = this.#handles(frame);
    const drag = this.#drag && this.#isCurrent(this.#drag) ? this.#drag : undefined;
    if (drag) {
      // The active control follows the pointer continuously, even while the live grid snaps to a whole cell count.
      const pointer = this.#coordinates!.viewToWorld(drag.lastEvent.view);
      const base = handles.find(({ type }) => type === drag.handle)?.center ?? drag.handleCenter;
      const center = {
        x: drag.handle === GridHandle.Rows ? base.x : pointer.x + drag.handleCenter.x - drag.start.x,
        y: drag.handle === GridHandle.Columns ? base.y : pointer.y + drag.handleCenter.y - drag.start.y,
      };
      handles = [...handles.filter(({ type }) => type !== drag.handle), { type: drag.handle, center }];
    }
    if (!handles.length && !this.#drag) return [];
    const scroll = runtime.scroll.manager.getState();
    const unit = 1 / runtime.render.context.getViewScale();
    const nodes: RenderNode<NodeProperties>[] = drag ? this.#previewNodes(drag, unit) : [];
    const handleColor = this.#theme.token('table.handle');
    for (const { type, center: { x, y } } of handles) {
      const key = `${this.key.key}:handle:${type}`;
      nodes.push(new CircleNode(x, y, handleRadius * unit, {
        nodeKey: key, fill: this.#theme.token('table.handle.surface'),
        stroke: type === this.#hover ? handleColor : this.#theme.token('table.handle.stroke'), strokeWidth: unit,
      }));
      nodes.push(new IconNode({ x: x - 4 * unit, y: y - 4 * unit, width: 8 * unit, height: 8 * unit }, {
        nodeKey: key + ':icon', stroke: handleColor, strokeWidth: 1.4 * unit, scale: unit,
        paths: type === GridHandle.Rows ? [[[0, 2], [8, 2]], [[0, 6], [8, 6]]]
          : type === GridHandle.Columns ? [[[2, 0], [2, 8]], [[6, 0], [6, 8]]]
          : [[[0, 8], [8, 8], [8, 0]]],
      }));
    }
    return [new ViewportOverlayNode({
      nodeKey: `${this.key.key}:handles`,
      rect: this.#coordinates!.getVisibleWorldRect(),
      depth: 10_030,
      offset: { x: -scroll.x, y: -scroll.y },
      layers: [{ nodes }],
    })];
  }

  #previewNodes(drag: Drag, unit: number): RenderNode<NodeProperties>[] {
    const { size } = drag;
    const point = this.#coordinates!.viewToWorld(drag.lastEvent.view);
    const label = this.#i18n.text('doc.table.size', { rows: size.rows, columns: size.columns });
    const font = `${12 * unit}px sans-serif`;
    const metrics = this.#runtime!.textShaper.shape({ text: label, font });
    const viewport = this.#coordinates!.getVisibleWorldRect();
    const width = metrics.width + 16 * unit,
      height = 24 * unit;
    const bubble = {
      x: Math.max(viewport.x, Math.min(point.x + 14 * unit, viewport.x + viewport.width - width)),
      y: Math.max(viewport.y, Math.min(point.y + 14 * unit, viewport.y + viewport.height - height)),
      width,
      height,
    };
    const radius = 5 * unit;
    return [
      new FixBoxNode<NodeProperties>(bubble, {
        nodeKey: this.key.key + ':bubble', fill: '#253041', skipHit: true, cornerRadius: [radius, radius, radius, radius],
      }),
      new LabelNode({ ...bubble, x: bubble.x + 8 * unit, width: width - 8 * unit }, {
        nodeKey: this.key.key + ':size', text: label, measuredWidth: metrics.width, font, textColor: '#ffffff', baseline: 16 * unit,
      }),
    ];
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    const drag = this.#drag;
    if (drag?.preview) this.#layouts?.setBlockPreview(drag.frame.index, drag.frame.table, null);
    this.#clearDrag();
    this.#targets = undefined;
    for (const dispose of this.#disposers.splice(0).reverse()) dispose();
    this.#runtime = undefined;
    this.#coordinates = undefined;
  }
}
