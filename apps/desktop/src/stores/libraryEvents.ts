import type { Event } from '../api/types';

/**
 * Whether `event` says that only what the user says about fonts changed: a tag, a rating, a
 * favorite mark, a note. No file, face or source came, went or changed, so the sources, the
 * problems, the duplicates and the cleanup history are as they were and are not read again.
 */
export function onlyUserData(event: Event): boolean {
  return event.type === 'libraryChanged' && !!event.userDataOf?.length;
}
