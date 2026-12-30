/** Pointer position normalized to the editor render root's view coordinates. */
export interface PointerCapturePoint {
  /** Shift modifier at the captured event, when available. */
  readonly shiftKey?: boolean;
  /** Alternate (Option/Alt) modifier at the captured event, when available. */
  readonly altKey?: boolean;
  /** Captured coordinates in the render root's local view units. */
  readonly view: {
    readonly x: number;
    readonly y: number;
  };
}

/** Callbacks active for one host-wide pointer capture session. */
export interface PointerCaptureHandlers {
  /** Restrict the session to this physical pointer, including touch and pen. */
  readonly pointerId?: number;
  /** Receives pointer movement while capture is active. */
  readonly onMove?: (event: PointerCapturePoint) => void;
  /** Receives the release that ends the capture session. */
  readonly onRelease: (event: PointerCapturePoint) => void;
  /** Receives host cancellation without committing the gesture. */
  readonly onCancel?: () => void;
}

/** Platform-neutral, editor-local host-wide pointer capture contract. */
export abstract class PointerCapture {
  /** DI token for resolving the pointer capture adapter. */
  public static readonly symbol: symbol = Symbol.for('PointerCapture');

  /** Whether this adapter delivers movement and release events outside the render root. */
  public get supportsCapture(): boolean {
    return true;
  }

  /** Hosts with pointer IDs can offer a cancellable press before compatibility mouse events. */
  public listenStart?(listener: (point: PointerCapturePoint, pointerId: number) => boolean): () => void;

  /** Starts one capture session and returns a disposer for that session. */
  abstract start(handlers: PointerCaptureHandlers): () => void;

  /** Stops the active session without invoking its release callback. */
  abstract stop(): void;
}
