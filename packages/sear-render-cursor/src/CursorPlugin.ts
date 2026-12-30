import { PresentationCommandBus } from '@searsuite/sear-assembly-commands';
import { EditorLifecycleStack, PluginKey, PresentationContributions, PresentationPlugin } from '@searsuite/sear-assembly-plugin';
import { defineCommand } from '@searsuite/sear-foundation-common';
import { Inject, Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';
import { Platform } from '@searsuite/sear-foundation-platform';
import { CursorEngine } from './CursorEngine';
import type { CursorClaim, CursorRule } from './CursorRule';
import { CursorToken } from './CursorToken';
import { PointerPlugin, type PointerPosition, type PointerHit, type PointerTarget } from './PointerPlugin';

const ClaimCursorCommand = defineCommand<'presentation', CursorClaim, symbol>('presentation.cursor.claim');
const ReleaseCursorCommand = defineCommand<'presentation', symbol, void>('presentation.cursor.release');

/** One output per presentation. PointerPlugin owns the geometry and DragPlugin owns capture. */
@Injectable()
export class CursorPlugin<P extends PointerPosition = PointerPosition> extends PresentationPlugin<{ readonly target: unknown }> {
  /** DI token for the editor-local CursorPlugin. */
  public static readonly symbol = Symbol.for('CursorPlugin');
  readonly #commands: PresentationCommandBus;
  readonly #leases = new Map<symbol, () => void>();
  readonly #engine: CursorEngine;
  readonly #pointer: PointerPlugin<P>;
  readonly #platform: Platform | undefined;
  readonly #rules = new PresentationContributions<CursorRule<P>>(() => {
    if (this.#pointer.position) this.#refresh();
  });
  readonly #claims = new PresentationContributions<CursorClaim>(() => this.#refresh());
  readonly #conflicts = new Set<string>();
  #presented: CursorToken | undefined;
  #mounted = false;

  /** Connect cursor rules to presentation commands, pointer hits and the host cursor engine. */
  public constructor(
    @Inject(PresentationCommandBus.symbol) commands: PresentationCommandBus,
    @Inject(CursorEngine.symbol) engine: CursorEngine,
    @Inject(PointerPlugin.symbol) pointer: PointerPlugin<P>,
    @Inject(Platform.symbol, { optional: true }) platform?: Platform,
  ) {
    super(new PluginKey('CursorPlugin'));
    this.#commands = commands;
    this.#engine = engine;
    this.#pointer = pointer;
    this.#platform = platform;
  }

  protected onInitialize({ target }: { readonly target: unknown }): () => void {
    const lifecycle = new EditorLifecycleStack();
    try {
      lifecycle.add(() => this.#engine.unmount());
      this.#engine.mount(target);
      this.#mounted = true;
      lifecycle.add(this.#commands.register(ClaimCursorCommand, ({ key, priority, token }) => {
        this.#validate(token);
        const id = Symbol('CursorClaim');
        this.#leases.set(id, this.#claims.register({ key, priority, token }));
        return id;
      }));
      lifecycle.add(this.#commands.register(ReleaseCursorCommand, (id) => {
        const release = this.#leases.get(id);
        this.#leases.delete(id);
        release?.();
      }));
      lifecycle.add(this.#pointer.subscribe(() => this.#refresh()));
      if (this.#pointer.position || this.#claims.ordered.length) this.#refresh();
    } catch (error) {
      this.#mounted = false;
      lifecycle.dispose();
      throw error;
    }
    return () => {
      this.#mounted = false;
      this.#leases.clear();
      this.#rules.clear();
      this.#claims.clear();
      this.#conflicts.clear();
      lifecycle.dispose();
    };
  }

  /** Require the editor's write permission for later registrations and removals. */
  public enforceRegistrationBoundary(assertWrite: () => void): void {
    this.#rules.enforceRegistrationBoundary(assertWrite);
  }

  /** Registers a decoration without changing pointer ownership. */
  public register(rule: CursorRule<P>): () => void {
    if (this.disposed) throw new SearError('Cursor plugin has been disposed.');
    if ('resolve' in rule ? typeof rule.resolve !== 'function' : typeof rule.test !== 'function')
      throw new SearError('A cursor rule requires a hit test or resolver.');
    if ('token' in rule) this.#validate(rule.token);
    return this.#rules.register(rule);
  }

  /** Holds a transient token while an interaction or embedded surface is active. */
  public claim(claim: CursorClaim): () => void {
    if (this.disposed) throw new SearError('Cursor plugin has been disposed.');
    const id = this.#commands.run(ClaimCursorCommand, claim).result;
    return () => {
      if (this.#leases.has(id)) this.#commands.run(ReleaseCursorCommand, id);
    };
  }

  /** Queries decoration only. Input handlers use PointerPlugin.hit for semantic targets. */
  public resolve(position: P): CursorToken {
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return CursorToken.Default;
    return this.#resolve(position, this.#pointer.hit(position));
  }

  #validate(token: CursorToken): void {
    if (typeof token !== 'string' || !token.trim()) throw new SearError('A cursor contribution requires a token.');
  }

  #refresh(): void {
    if (!this.#mounted) return;
    const token = this.#resolve(this.#pointer.position, this.#pointer.current, this.#claims.ordered[0]);
    if (token === this.#presented) return;
    this.#engine.apply(token);
    this.#presented = token;
  }

  #resolve(position: P | undefined, hit: PointerHit | undefined, claim?: CursorClaim): CursorToken {
    let winner: CursorClaim | CursorRule<P> | undefined = claim;
    let token: CursorToken = claim?.token ?? CursorToken.Default;
    if (!position) return token;
    for (const entry of this.#rules.ordered) {
      if (winner && entry.priority < winner.priority) break;
      const candidate = 'resolve' in entry
        ? entry.resolve(position, hit)
        : entry.test(position, hit) ? entry.token : undefined;
      if (candidate === undefined) continue;
      if (!winner || entry.priority > winner.priority) {
        winner = entry;
        token = candidate;
      } else if (this.#platform) {
        const conflict = [entry.key, winner.key].map(String).sort().join(', ');
        if (!this.#conflicts.has(conflict)) {
          this.#conflicts.add(conflict);
          this.#platform.warn('Cursor rules share priority ' + entry.priority + ' (' + conflict + ').');
        }
      }
    }
    return token;
  }
}

/** A feature contributes its interaction geometry once and maps its own hit to a token. */
export function registerPointerTarget<P extends PointerPosition, T>(
  pointer: PointerPlugin<P>,
  cursor: CursorPlugin<P>,
  target: PointerTarget<P, T> & { readonly token: CursorToken | ((value: T) => CursorToken | undefined) },
): () => void {
  const { key, priority, hit, token } = target;
  const removeCursor = cursor.register({
    key, priority,
    resolve: (_, current) => current?.key === key
      ? typeof token === 'function' ? token(current.value as T) : token
      : undefined,
  });
  try {
    const removeTarget = pointer.register({ key, priority, hit });
    return () => {
      removeTarget();
      removeCursor();
    };
  } catch (error) {
    removeCursor();
    throw error;
  }
}
