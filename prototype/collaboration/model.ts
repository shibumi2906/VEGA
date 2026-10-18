import * as Y from 'yjs';

/** Prototype transport: acknowledged updates are sequenced on a single authority. */
export class Authority {
  readonly doc = new Y.Doc();
  sequence = 0;
  epoch = 1;
  readonly operations = new Set<string>();
  order = ['scene-a', 'scene-b'];
  accept(id: string, epoch: number, update: Uint8Array): number {
    if (epoch !== this.epoch) throw new Error('STALE_EPOCH');
    if (!this.operations.has(id)) {
      Y.applyUpdate(this.doc, update, 'server');
      this.operations.add(id);
      this.sequence++;
    }
    return this.sequence;
  }
  move(sceneId: string, target: number, expectedSequence: number): number {
    if (expectedSequence !== this.sequence) throw new Error('STALE_STRUCTURE');
    if (
      !this.order.includes(sceneId) ||
      !Number.isInteger(target) ||
      target < 0 ||
      target >= this.order.length
    )
      throw new Error('INVALID_MOVE');
    this.order = this.order.filter((id) => id !== sceneId);
    this.order.splice(target, 0, sceneId);
    return ++this.sequence;
  }
  snapshot(barrier: number): {
    sequence: number;
    epoch: number;
    order: string[];
    update: Uint8Array;
  } {
    if (barrier !== this.sequence) throw new Error('BARRIER_NOT_CURRENT');
    return {
      sequence: barrier,
      epoch: this.epoch,
      order: [...this.order],
      update: Y.encodeStateAsUpdate(this.doc),
    };
  }
}

export function anchorState(doc: Y.Doc, anchor: Y.RelativePosition, sceneExists: boolean) {
  const position = Y.createAbsolutePositionFromRelativePosition(anchor, doc);
  return sceneExists && position
    ? { status: 'active' as const, index: position.index }
    : { status: 'historical' as const };
}
