import { ThemePlugin } from '@searsuite/sear-render';
import { ReadBoardDocumentQuery, ReadBoardNodeQuery, UpdateBoardNodesCommand } from '@searsuite/sear-assembly-board';
import { type BoardCommandBus, type QueryRegistry } from '@searsuite/sear-assembly-commands';
import { type BoardViewFrame, type SearCoreBoard } from '@searsuite/sear-assembly-core';
import { EditorLifecycleStack, PluginKey } from '@searsuite/sear-assembly-plugin';
import { validateBoardNode, type BoardNode } from '@searsuite/sear-domain-board';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { type PositionRectProps } from '@searsuite/sear-foundation-rect';
import { type ObservationRegistry } from '@searsuite/sear-foundation-subscription';
import {
  EmbeddedEditorViewRegistry,
  projectViewToWorld,
  type CoordinatePoint,
} from '@searsuite/sear-render-context';
import { CursorPlugin, CursorToken, DragPlugin, PointerPlugin, dragThresholdReached, registerPointerTarget } from '@searsuite/sear-render-cursor';
import { type EventWithOffsetAndTarget } from '@searsuite/sear-render-event-engine';
import { ShortcutPlugin } from '@searsuite/sear-render-input';
import {
  CircleNode, FixBoxNode, RectOutlineNode, RetainedRenderLayer, type RenderNode, type NodeProperties,
} from '@searsuite/sear-render-node';
import { type BoardViewRuntime, BoardView, type BoardViewSetupContext } from '../../BoardView';
import { RenderBoardCommand } from '../../BoardViewCommands';
import {
  type BeginBoardGesture,
  type BoardPointerPosition,
  BeginBoardGestureCommand,
  UpdateBoardGestureCommand,
  EndBoardGestureCommand,
  CancelBoardGestureCommand,
  SetBoardSelectionCommand,
  ReadBoardSelectionQuery,
  BoardSelectionObservation,
  MoveBoardSelectionCommand,
} from './BoardSelectionCommands';
import {
  BoardResizeCorner,
  boardResizeCorners,
  boardMarqueeBounds,
  boardSelectionBounds,
  hitBoardResizeCorner,
  moveBoardSelection,
  resizeBoardSelection,
} from './BoardSelectionGeometry';

const handleRadius = 6;
const handleHitRadius = handleRadius + 4;
const dragThreshold = 3;

type TransformGesture = {
  readonly kind: 'move' | 'resize';
  readonly start: CoordinatePoint;
  readonly nodes: readonly BoardNode[];
  readonly corner?: BoardResizeCorner;
  readonly clickId?: string;
};
type MarqueeGesture = {
  readonly kind: 'marquee';
  readonly start: CoordinatePoint;
  readonly initialSelection: readonly string[];
  readonly extend: boolean;
};
type Gesture = (TransformGesture | MarqueeGesture) & { readonly startView: CoordinatePoint };
type PointerEvent = EventWithOffsetAndTarget<NodeProperties>;

/** Optional Board selection, marquee, placement movement and corner resizing. */
@Injectable()
export class BoardSelectionView extends BoardView {
  public static readonly symbol = Symbol.for('BoardSelectionView');
  readonly #listeners = new Set<(ids: readonly string[]) => void>();
  #runtime!: BoardViewRuntime;
  #core!: SearCoreBoard;
  #resources!: EmbeddedEditorViewRegistry;
  #disposeResourceRemoval: (() => void) | undefined;
  readonly #cursor: CursorPlugin;
  #theme!: ThemePlugin;
  readonly #pointer: PointerPlugin;
  readonly #drag: DragPlugin;
  readonly #rules = new EditorLifecycleStack();
  #releaseCapture: (() => void) | undefined;
  #selected: readonly string[] = [];
  #gesture: Gesture | undefined;
  #preview = new Map<string, PositionRectProps>();
  #marquee: PositionRectProps | undefined;
  readonly #overlay = new RetainedRenderLayer();
  #dragged = false;
  #lastPointer: BoardPointerPosition | undefined;

  public constructor(
    @Inject(CursorPlugin.symbol) cursor: CursorPlugin,
    @Inject(PointerPlugin.symbol) pointer: PointerPlugin,
    @Inject(DragPlugin.symbol) drag: DragPlugin,
  ) {
    super(new PluginKey('BoardSelectionView'));
    this.#cursor = cursor;
    this.#pointer = pointer;
    this.#drag = drag;
  }

  public configure({ container, core, runtime }: BoardViewSetupContext): void {
    this.#core = core;
    this.#theme = container.resolve(ThemePlugin.symbol);
    this.#rules.add(this.#theme.register({ key: this.key.key, priority: 0, tokens: {
      'selection.stroke': '#3267fa', 'selection.fill': 'rgba(50,103,250,0.12)', 'selection.handle.stroke': '#ffffff',
    } }));
    this.#runtime = runtime;
    this.#resources = container.resolve(EmbeddedEditorViewRegistry.symbol);
    this.#disposeResourceRemoval = this.#resources.subscribeRemovals(() => {
      this.#clearGesture();
      this.#pruneSelection();
    });
    if (runtime.renderOnly) return;
    this.#rules.add(this.#registerShortcuts(container.resolve(ShortcutPlugin.symbol)));
    this.#rules.add(registerPointerTarget(this.#pointer, this.#cursor, {
      key: this.key.key + ':placement',
      priority: 10,
      token: CursorToken.Move,
      hit: (view) => this.#core.placementIdAt(view),
    }));
    this.#rules.add(registerPointerTarget(this.#pointer, this.#cursor, {
      key: this.key.key + ':corner',
      priority: 20,
      hit: (view) => this.#hitCorner(view),
      token: (corner) => this.#resizeCursor(corner),
    }));
  }

  public registerCommands(commands: BoardCommandBus): void {
    commands.register(SetBoardSelectionCommand, (ids) => {
      this.#clearGesture();
      this.#setSelection([...new Set(ids)].filter((id) => this.#core.readPlacement(id) !== undefined));
      this.#render();
    });
    commands.register(BeginBoardGestureCommand, (input) => this.#begin(input));
    commands.register(UpdateBoardGestureCommand, (input) => this.#update(input));
    commands.register(EndBoardGestureCommand, (input) => this.#end(input));
    commands.register(CancelBoardGestureCommand, () => this.#cancel());
    commands.register(MoveBoardSelectionCommand, (delta) => {
      this.#validatePoint(delta);
      if (this.#gesture) return;
      this.#commit(moveBoardSelection(this.#readSelectedNodes(), delta));
    });
  }

  public registerQueries(queries: QueryRegistry): void {
    queries.register(ReadBoardSelectionQuery, () => [...this.#selected]);
  }

  public registerObservations(observations: ObservationRegistry): void {
    observations.register(BoardSelectionObservation, {
      getSnapshot: () => [...this.#selected],
      subscribe: (listener) => {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
      },
    });
  }

  #registerShortcuts(shortcuts: ShortcutPlugin): () => void {
    const nudge = (x: number, y: number) => (shift: boolean, primary: boolean, alt?: boolean) => {
      if (primary || alt || !this.#selected.length) return false;
      const step = shift ? 10 : 1;
      this.#runtime.commands.run(MoveBoardSelectionCommand, { x: x * step, y: y * step });
    };
    const cancelActive = () => {
      if (this.#gesture) this.#runtime.commands.run(CancelBoardGestureCommand, undefined);
    };
    this.#rules.add(shortcuts.register({
      key: this.key.key + ':focus', priority: 11,
      handle: event => {
        if (event.key === 'Tab') cancelActive();
        return false;
      },
      release: event => { if (event.release === 'blur') cancelActive(); },
    }));
    return shortcuts.bind(this.key.key, 10, {
      onEscape: () => {
        if (!this.#gesture && !this.#selected.length) return false;
        this.#runtime.commands.run(CancelBoardGestureCommand, undefined);
        return true;
      },
      onSelectAll: () => {
        const ids = this.#runtime.queries.run(ReadBoardDocumentQuery, undefined).nodes.map((node) => node.id);
        this.#runtime.commands.run(SetBoardSelectionCommand, ids);
      },
      onArrowLeft: nudge(-1, 0),
      onArrowRight: nudge(1, 0),
      onArrowUp: nudge(0, -1),
      onArrowDown: nudge(0, 1),
    });
  }

  public onMouseDown(_core: SearCoreBoard, { origin }: PointerEvent): boolean | void {
    if (origin.button !== undefined && origin.button !== 0) return;
    const view = { x: origin.offsetX, y: origin.offsetY };
    const hit = this.#pointer.hit(view);
    const corner = hit?.key === this.key.key + ':corner' ? hit.value as BoardResizeCorner : undefined;
    const targetId = hit?.key === this.key.key + ':placement' ? hit.value as string : undefined;
    if (hit && !corner && !targetId) return;
    this.#runtime.commands.run(BeginBoardGestureCommand, {
      view,
      shiftKey: origin.shiftKey === true || origin.metaKey === true,
      ...(corner ? { corner } : targetId ? { targetId } : {}),
    });
    return false;
  }

  public onMouseMove(_core: SearCoreBoard, { origin }: PointerEvent): void {
    if (this.#gesture && !this.#drag.supportsCapture)
      this.#runtime.commands.run(UpdateBoardGestureCommand, {
        view: { x: origin.offsetX, y: origin.offsetY },
        shiftKey: origin.shiftKey === true,
      });
  }

  public onMouseUp(_core: SearCoreBoard, { origin }: PointerEvent): void {
    if (this.#gesture && !this.#drag.supportsCapture)
      this.#runtime.commands.run(EndBoardGestureCommand, {
        view: { x: origin.offsetX, y: origin.offsetY },
        shiftKey: origin.shiftKey === true,
      });
  }

  public projectPlacement(placement: BoardNode): PositionRectProps | undefined {
    const bounds = this.#preview.get(placement.id);
    return bounds && { ...bounds };
  }

  public renderOverlay({ camera }: BoardViewFrame): readonly RenderNode<NodeProperties>[] {
    const strokeWidth = 1 / camera.zoom;
    const selectionColor = this.#theme.token('selection.stroke');
    const key = this.key.key;
    return this.#overlay.render(({ node }) => {
      const marquee = this.#marquee;
      if (marquee) {
        const { x, y, width, height } = marquee;
        const fill = this.#theme.token('selection.fill');
        node(key + ':marquee', [x, y, width, height, fill, selectionColor, strokeWidth], (nodeKey) =>
          new FixBoxNode<NodeProperties>(marquee, {
            nodeKey, fill, stroke: selectionColor, strokeWidth, skipHit: true, exactStroke: true,
          }));
        return;
      }
      const nodes = this.#selected.flatMap((id) => {
        const placement = this.#core.readPlacement(id);
        return placement ? [placement] : [];
      });
      const bounds = boardSelectionBounds(nodes);
      if (!bounds) return;
      if (nodes.length > 1) {
        const inputs = [selectionColor, strokeWidth];
        for (const rect of nodes) inputs.push(rect.x, rect.y, rect.width, rect.height);
        node(key + ':outline', inputs, (nodeKey) =>
          new RectOutlineNode(bounds, [...nodes, bounds], { nodeKey, stroke: selectionColor, strokeWidth }));
      }
      const stroke = this.#theme.token('selection.handle.stroke');
      const radius = handleRadius / camera.zoom;
      for (const corner of boardResizeCorners) {
        const x = bounds.x + corner.x * bounds.width;
        const y = bounds.y + corner.y * bounds.height;
        node(`${key}:handle:${corner.x}:${corner.y}`, [x, y, radius, selectionColor, stroke, strokeWidth], (nodeKey) =>
          new CircleNode(x, y, radius, { nodeKey, fill: selectionColor, stroke, strokeWidth }));
      }
    });
  }

  public onCommit(): void {
    this.assertRuntimeWriteAllowed();
    // An independently committed change invalidates a gesture's original geometry.
    this.#clearGesture();
    this.#pruneSelection();
  }

  public destroyView(): void {
    this.assertRuntimeWriteAllowed();
    this.#overlay.clear();
    this.#disposeResourceRemoval?.();
    this.#clearGesture();
    this.#rules.dispose();
    this.#listeners.clear();
  }

  #begin(input: BeginBoardGesture): void {
    this.assertRuntimeWriteAllowed();
    this.#validatePoint(input.view);
    if (input.corner && !boardResizeCorners.some(({ corner }) => corner === input.corner))
      throw new SearError('Invalid Board resize corner.', { corner: input.corner });
    this.#clearGesture();
    this.#lastPointer = input;
    const startView = { ...input.view };
    const start = this.#world(input.view);
    const target = input.targetId && this.#core.readPlacement(input.targetId);
    if (input.corner && this.#readSelectedNodes().length) {
      this.#gesture = { kind: 'resize', start, startView, nodes: this.#readSelectedNodes(), corner: input.corner };
    } else if (target) {
      const selected = this.#selected.includes(target.id);
      if (input.shiftKey) {
        this.#setSelection(selected ? this.#selected.filter((id) => id !== target.id) : [...this.#selected, target.id]);
        if (selected) {
          this.#render();
          return;
        }
      } else if (!selected) this.#setSelection([target.id]);
      this.#gesture = {
        kind: 'move',
        start, startView,
        nodes: this.#readSelectedNodes(),
        ...(input.shiftKey ? {} : { clickId: target.id }),
      };
    } else {
      const initialSelection = this.#selected;
      if (!input.shiftKey) this.#setSelection([]);
      this.#gesture = { kind: 'marquee', start, startView, initialSelection, extend: input.shiftKey === true };
    }
    try {
      this.#releaseCapture = this.#drag.start({
        owner: this.key.key,
        cursor: {
          priority: 50,
          token: this.#gesture.kind === 'marquee'
            ? CursorToken.Default
            : this.#gesture.corner ? this.#resizeCursor(this.#gesture.corner) : CursorToken.Move,
        },
        onMove: (point) => this.#runtime.commands.run(UpdateBoardGestureCommand, point),
        onRelease: (point) => this.#runtime.commands.run(EndBoardGestureCommand, point),
        onCancel: () => this.#runtime.commands.run(CancelBoardGestureCommand, undefined),
      });
      this.#render();
    } catch (error) {
      this.#cancel();
      throw error;
    }
  }

  #update(input: BoardPointerPosition, redraw = true): void {
    this.assertRuntimeWriteAllowed();
    const gesture = this.#gesture;
    if (!gesture) return;
    this.#validatePoint(input.view);
    this.#lastPointer = input;
    const point = this.#world(input.view);
    const delta = { x: point.x - gesture.start.x, y: point.y - gesture.start.y };
    if (!this.#dragged && !dragThresholdReached(gesture.startView, input.view, dragThreshold)) return;
    this.#dragged = true;
    if (gesture.kind === 'marquee') {
      this.#marquee = boardMarqueeBounds(gesture.start, point);
      const enclosed = this.#core.queryPlacements(this.#marquee).map((node) => node.id);
      this.#setSelection([...new Set([...(gesture.extend ? gesture.initialSelection : []), ...enclosed])]);
    } else if (gesture.kind === 'resize') {
      this.#preview = resizeBoardSelection(
        gesture.nodes,
        boardSelectionBounds(gesture.nodes)!,
        gesture.corner!,
        delta,
        input.shiftKey === true,
      );
    } else {
      this.#preview = moveBoardSelection(gesture.nodes, delta);
    }
    if (gesture.kind !== 'marquee') {
      try {
        for (const node of gesture.nodes) validateBoardNode({ ...node, ...this.#preview.get(node.id) });
      } catch (error) {
        this.#cancel();
        throw error;
      }
    }
    if (redraw) this.#render();
  }

  #end(input: BoardPointerPosition): void {
    this.assertRuntimeWriteAllowed();
    const gesture = this.#gesture;
    if (!gesture) return;
    // Camera changes can move the preview on screen without a pointer move.
    const last = this.#lastPointer;
    if (!last || input.view.x !== last.view.x || input.view.y !== last.view.y || !!input.shiftKey !== !!last.shiftKey)
      this.#update(input, false);
    const preview = this.#preview;
    if (!this.#dragged && gesture.kind === 'move' && gesture.clickId) this.#setSelection([gesture.clickId]);
    this.#clearGesture();
    try {
      if (this.#commit(preview)) return;
    } catch (error) {
      this.#render();
      throw error;
    }
    this.#render();
  }

  #cancel(): void {
    this.assertRuntimeWriteAllowed();
    const gesture = this.#gesture;
    this.#clearGesture();
    if (gesture?.kind === 'marquee') this.#setSelection(gesture.initialSelection);
    else if (!gesture) this.#setSelection([]);
    this.#render();
  }

  #clearGesture(): void {
    this.#releaseCapture?.();
    this.#releaseCapture = undefined;
    this.#gesture = undefined;
    this.#preview = new Map();
    this.#marquee = undefined;
    this.#dragged = false;
    this.#lastPointer = undefined;
  }

  #setSelection(ids: readonly string[]): void {
    this.assertRuntimeWriteAllowed();
    if (ids.length === this.#selected.length && ids.every((id, index) => id === this.#selected[index])) return;
    this.#selected = [...ids];
    this.#runtime.commands.runWithoutMutationAuthority(() => {
      for (const listener of this.#listeners) {
        try {
          listener([...this.#selected]);
        } catch (error) {
          this.#runtime.platform.warn('Board selection listener failed.', error);
        }
      }
    });
  }

  #pruneSelection(): void {
    this.#setSelection(
      this.#selected.filter((id) => {
        const node = this.#runtime.queries.run(ReadBoardNodeQuery, id);
        return node !== null && this.#resources.has(node.type);
      }),
    );
  }

  #readSelectedNodes(): BoardNode[] {
    return this.#selected.flatMap((id) => {
      const node = this.#runtime.queries.run(ReadBoardNodeQuery, id);
      return node ? [node] : [];
    });
  }

  #commit(preview: ReadonlyMap<string, PositionRectProps>): boolean {
    const updates = [...preview].flatMap(([id, geometry]) => {
      const original = this.#runtime.queries.run(ReadBoardNodeQuery, id);
      return original &&
        (original.x !== geometry.x ||
          original.y !== geometry.y ||
          original.width !== geometry.width ||
          original.height !== geometry.height)
        ? [{ id, geometry }]
        : [];
    });
    if (!updates.length) return false;
    this.#runtime.commands.run(UpdateBoardNodesCommand, updates);
    return true;
  }

  #world(view: CoordinatePoint): CoordinatePoint {
    const { camera } = this.#core.readFrame();
    const point = projectViewToWorld(view, camera, camera.zoom);
    this.#validatePoint(point);
    return point;
  }

  #hitCorner(view: CoordinatePoint): BoardResizeCorner | undefined {
    const bounds = boardSelectionBounds(
      this.#selected.flatMap((id) => {
        const node = this.#core.readPlacement(id);
        return node ? [node] : [];
      }),
    );
    return (
      bounds && hitBoardResizeCorner(bounds, this.#world(view), handleHitRadius / this.#core.readFrame().camera.zoom)
    );
  }

  #resizeCursor(corner: BoardResizeCorner): CursorToken {
    return corner === BoardResizeCorner.TopLeft || corner === BoardResizeCorner.BottomRight
      ? CursorToken.DiagonalResizeNWSE
      : CursorToken.DiagonalResizeNESW;
  }

  #validatePoint(point: CoordinatePoint): void {
    if (![point.x, point.y].every(Number.isFinite)) throw new SearError('Invalid Board pointer position.', { point });
  }

  #render(): void {
    this.#runtime.commands.run(RenderBoardCommand, undefined);
  }
}
