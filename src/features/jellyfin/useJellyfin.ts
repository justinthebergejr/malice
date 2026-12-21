import { useEffect, useSyncExternalStore } from 'react';
import { isTauri } from '../../core/platform/runtime';
import { jellyfinSignIn, jellyfinSignOut, jellyfinStatus, type JellyfinStatus } from '../../core/platform/jellyfin';

/** Jellyfin sign-in state, shared by Settings, the sidebar and the Jellyfin page. */
let current: JellyfinStatus | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function set(next: JellyfinStatus | null) {
  current = next;
  loaded = true;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// Module-level, so they are stable across renders (safe as effect dependencies).
const signIn = async (server: string, username: string, password: string) => set(await jellyfinSignIn(server, username, password));
const signOut = async () => { await jellyfinSignOut(); set(null); };
/** The server ended the session (token revoked): show signed out. */
const expired = () => set(null);

/** Desktop app only: the web server has no Jellyfin commands. */
export function useJellyfin() {
  const available = isTauri();
  const status = useSyncExternalStore(subscribe, () => current);
  useEffect(() => {
    if (!available || loaded) return;
    jellyfinStatus().then(set, () => set(null));
  }, [available]);
  return { available, status, signIn, signOut, expired };
}
