import { defineDocQuery, type DocCommandDefinition } from '@searsuite/sear-assembly-commands';
import { type DocNodeId, type ReadonlyDocNodeSchema } from '@searsuite/sear-domain-doc';
import { Injectable } from '@searsuite/sear-foundation-di';
import { SearError } from '@searsuite/sear-foundation-error';

/** A top-level block and its position in the current authoritative document. */
export interface DocBlockActionTarget {
  readonly parent?: ReadonlyDocNodeSchema;
  readonly index: number;
  readonly count: number;
  readonly node: ReadonlyDocNodeSchema;
}

/** A drop boundary in the document's pre-move block order. */
export interface DocBlockMoveInput {
  /** Optional destination sibling container for a nested drag, in pre-move coordinates. */
  readonly destinationPath?: readonly number[];
  readonly boundary: number;
}

/** Node owners contribute commands and pure availability predicates during setup. */
export interface DocBlockActionDefinition {
  readonly command: DocCommandDefinition<void>;
  readonly label: string;
  readonly isEnabled?: (target: DocBlockActionTarget) => boolean;
  readonly isVisible?: (target: DocBlockActionTarget) => boolean;
  readonly destructive?: boolean;
}

/** Optional contextual actions and drag command supplied by a node owner. */
export interface DocBlockInteractionContribution {
  readonly nodeType: string;
  readonly actions?: readonly DocBlockActionDefinition[];
  readonly move?: DocCommandDefinition<DocBlockMoveInput>;
  /** The contributed command can move a selection of multiple root blocks. */
  readonly moveMultiple?: boolean;
}

/** Detached action information for a host menu. */
export interface DocBlockAction {
  readonly commandId: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly destructive?: boolean;
}

/** The registered interaction contract for one visible document block. */
export interface DocBlockInteraction {
  /** Complete structural path when a child owns its own block actions. */
  readonly path?: readonly number[];

  readonly index: number;
  readonly id: DocNodeId;
  readonly selected: boolean;
  readonly actions: readonly DocBlockAction[];
  readonly moveCommandId?: string;
}

/** Reads the actions contributed for a root block without changing the active selection. */
export const ReadDocBlockInteractionQuery = defineDocQuery<number | readonly number[], DocBlockInteraction | null>('doc.block.interaction.read');

/** Editor-local registry of node-owned commands, sealed before interaction begins. */
@Injectable()
export class DocBlockInteractionRegistry {
  public static readonly symbol = Symbol.for('DocBlockInteractionRegistry');
  readonly #definitions = new Map<string, DocBlockInteractionContribution>();
  #sealed = false;

  public register(contribution: DocBlockInteractionContribution): void {
    if (this.#sealed) throw new SearError('Doc block interactions must be registered during setup.');
    const previous = this.#definitions.get(contribution.nodeType);
    const actions = [...(previous?.actions ?? []), ...(contribution.actions ?? [])];
    if (new Set(actions.map((action) => action.command.id)).size !== actions.length)
      throw new SearError('Duplicate Doc block action.', { nodeType: contribution.nodeType });
    if (previous?.move && contribution.move)
      throw new SearError('Duplicate Doc block drag command.', { nodeType: contribution.nodeType });
    const move = contribution.move ?? previous?.move;
    this.#definitions.set(contribution.nodeType, Object.freeze({
      nodeType: contribution.nodeType,
      actions: Object.freeze(actions.map((action) => Object.freeze({ ...action }))),
      ...(move ? { move, moveMultiple: (contribution.move ? contribution : previous)?.moveMultiple ?? false } : {}),
    }));
  }

  public seal(): void { this.#sealed = true; }

  public readMove(nodeType: string, multiple: boolean): string | undefined {
    const contribution = this.#definitions.get(nodeType);
    return !multiple || contribution?.moveMultiple ? contribution?.move?.id : undefined;
  }

  public read(target: DocBlockActionTarget): Pick<DocBlockInteraction, 'actions' | 'moveCommandId'> | null {
    const definition = this.#definitions.get(target.node.type);
    if (!definition) return null;
    return {
      actions: (definition.actions ?? []).filter((action) => action.isVisible?.(target) ?? true).map((action) => ({
        commandId: action.command.id,
        label: action.label,
        enabled: action.isEnabled?.(target) ?? true,
        ...(action.destructive ? { destructive: true } : {}),
      })),
      ...(definition.move ? { moveCommandId: definition.move.id } : {}),
    };
  }
}
