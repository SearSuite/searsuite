# @searsuite/sear-render-cursor

Sheet, Doc, Board and BaseBook install `PointerPlugin`, `CursorPlugin` and `DragPlugin` in each presentation's DI container. The pointer resolves semantic targets. The cursor plugin chooses a visual token. The drag plugin owns one capture session and releases its transient cursor on completion or cancellation.

Each presentation registers its own `PresentationCommandBus`. Pointer samples and geometry refreshes, cursor claims, drag ownership and frame requests use its typed commands. Reads such as `pointer.hit` and `cursor.resolve` are side-effect free. Feature callbacks dispatch selection and document changes through the owning editor’s commands.

## Register a feature

Pass `presentationPlugins: [CornerLink]` to any of the four editor factories. The same implementation works with logical pointer coordinates on each surface.

```ts
import { PluginKey, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { CursorPlugin, CursorToken, PointerPlugin, registerPointerTarget } from '@searsuite/sear-render-cursor';

@Injectable()
class CornerLink extends PresentationPlugin {
  static readonly symbol = Symbol('CornerLink');

  readonly #pointer: PointerPlugin;
  readonly #cursor: CursorPlugin;

  constructor(
    @Inject(PointerPlugin.symbol) pointer: PointerPlugin,
    @Inject(CursorPlugin.symbol) cursor: CursorPlugin,
  ) {
    super(new PluginKey('CornerLink'));
    this.#pointer = pointer;
    this.#cursor = cursor;
  }

  protected onInitialize() {
    return registerPointerTarget(this.#pointer, this.#cursor, {
      key: this.key.key,
      priority: 200,
      token: CursorToken.Pointer,
      hit: ({ x, y }) => x >= 0 && y >= 0 && x < 24 && y < 24 ? 'corner' : undefined,
    });
  }
}
```

Use `pointer.hit(point)` from a feature command to read the winning target's key and semantic value. Only `undefined` indicates a miss. Larger priorities win, with newer registrations winning ties. Use `pointer.current` for the cached hover result and `pointer.refresh()` when layout has changed beneath a stationary pointer. An editor whose hit layer changes during layout updates the pointer with its new local scene data after that layer is ready.

Use `pointer.register` for a target without a decoration and `cursor.register` for a decoration without a target. Decorations and temporary cursor claims never change the result of `pointer.hit`. Return each registration's disposer from the feature's initialization hook.

Start a gesture with `drag.start({ owner, cursor, onMove, onRelease, onCancel })`. Capture callbacks dispatch the feature's view commands. The optional cursor defines a token and priority. Use `drag.setCursor(owner, token)` when the drop target changes. Starting another gesture cancels the previous owner. Calling a session's disposer releases only that session. The feature owns its preview and commits changes only from its release command. For edge scrolling, set `onFrame` to dispatch a command and request the next frame with `drag.requestFrame(owner)`. Duplicate frame requests coalesce. The drag releases pending frames on every exit path. `dragEdgeDelta` and `dragThresholdReached` use logical coordinates.

When `drag.supportsCapture` is false, the feature receives pointer movement and release through its local surface. Hosts that already capture by native pointer identifier use `capture: false` and release their own native handle when the gesture ends. Every drag still has one presentation-local owner.

Use `WebCursorEngine` for a browser surface and `HeadlessCursorEngine` for a presentation without native output. An embedded presentation uses `ScopedCursorEngine` to forward its winning token to the parent while active. Only the parent owns the native pointer.

[API reference](https://searsuite.com/docs/ref/#sear-render-cursor)

## Repository

Repository: [searsuite/packages/sear-render-cursor](https://github.com/SearSuite/searsuite/tree/main/packages/sear-render-cursor).

## Input routing

Register a target once and use its key in both cursor and input contributions. `pointer.registerInput` accepts a kind or list of kinds, a stable key, priority, optional target key and handler. The first handler returning true consumes the sample. `pointer.refresh()` updates hover and cursor geometry without replaying the gesture. A leave event has no winning target.

For pen and touch gestures, pass the physical `pointerId` to `drag.start`. The adapter ignores unrelated moves and releases. Capture loss and cancellation release the transient cursor and discard the preview. Only the owning pointer’s release commits the operation.
