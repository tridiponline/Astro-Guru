// SQLite-backed localStorage on iOS/Android; a no-op on web, where the
// browser's localStorage is used. Must run before browserLocalStorage().
import 'expo-sqlite/localStorage/install';
import { browserLocalStorage, MemoryStorage, type KeyValueStorage } from '@astro-guru/domain';

/** The device store for the local-first app document. */
export const deviceStorage: KeyValueStorage = browserLocalStorage() ?? new MemoryStorage();
