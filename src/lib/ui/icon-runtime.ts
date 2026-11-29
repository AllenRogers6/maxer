import {
  ICON_STORAGE_KEY,
  loadIconPreferences,
  type IconPreferences
} from './icons.js';

type Listener = (preferences: IconPreferences) => void;

const listeners = new Set<Listener>();
let cachedPreferences: IconPreferences | null = null;
let listening = false;

function readPreferences(): IconPreferences {
  let preferences: IconPreferences;
  try {
    preferences = loadIconPreferences(window.localStorage);
  } catch {
    preferences = loadIconPreferences({ getItem: () => null });
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.iconStyle = preferences.style;
  }
  return preferences;
}

function notifyListeners(): void {
  if (typeof window === 'undefined') return;
  cachedPreferences = readPreferences();
  for (const listener of listeners) listener(cachedPreferences);
}

function handleStorageChange(event: StorageEvent): void {
  if (event.key === ICON_STORAGE_KEY || event.key === null) notifyListeners();
}

function attachListeners(): void {
  if (listening || typeof window === 'undefined') return;
  window.addEventListener('maxer-icons-change', notifyListeners);
  window.addEventListener('storage', handleStorageChange);
  listening = true;
}

function detachListeners(): void {
  if (!listening || typeof window === 'undefined') return;
  window.removeEventListener('maxer-icons-change', notifyListeners);
  window.removeEventListener('storage', handleStorageChange);
  listening = false;
  cachedPreferences = null;
}

export function subscribeIconPreferences(listener: Listener): () => void {
  if (typeof window === 'undefined') return () => undefined;
  attachListeners();
  cachedPreferences ??= readPreferences();
  listeners.add(listener);
  listener(cachedPreferences);

  return () => {
    listeners.delete(listener);
    if (!listeners.size) detachListeners();
  };
}
