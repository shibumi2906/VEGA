import { IdentityError } from '../../identity/service.js';
/** Stage146 placeholder. No destructive operation exists until policy and AC-049 are implemented. */
export class PendingDeletion {
  request(): never {
    throw new IdentityError(503, 'DELETION_NOT_CONFIGURED');
  }
  purge(): never {
    throw new IdentityError(503, 'DELETION_NOT_CONFIGURED');
  }
  replayTombstones(): never {
    throw new IdentityError(503, 'TOMBSTONE_REPLAY_NOT_IMPLEMENTED');
  }
}
