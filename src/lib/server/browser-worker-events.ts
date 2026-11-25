export interface BrowserWorkerEventHandlers {
  onNavigation?: () => void;
  onRelevantResponse?: (status: number) => void;
}

export class BrowserWorkerEventChannel {
  private readonly listeners = new Map<string, Set<BrowserWorkerEventHandlers>>();

  subscribe(sessionId: string, handlers: BrowserWorkerEventHandlers): () => void {
    if (!/^[a-f0-9-]{36}$/i.test(sessionId)) throw new Error('Invalid browser session identifier.');
    const entries = this.listeners.get(sessionId) ?? new Set<BrowserWorkerEventHandlers>();
    entries.add(handlers);
    this.listeners.set(sessionId, entries);
    return () => {
      entries.delete(handlers);
      if (entries.size === 0) this.listeners.delete(sessionId);
    };
  }

  dispatch(value: unknown): boolean {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const event = value as Record<string, unknown>;
    if (typeof event.sessionId !== 'string' || !/^[a-f0-9-]{36}$/i.test(event.sessionId)) return false;
    if (event.type === 'navigation') {
      if (Object.keys(event).some((key) => !['sessionId', 'type'].includes(key))) return false;
      for (const listener of this.listeners.get(event.sessionId) ?? []) listener.onNavigation?.();
      return true;
    }
    if (event.type === 'response') {
      if (!Number.isInteger(event.status) || Number(event.status) < 100 || Number(event.status) > 599 ||
          Object.keys(event).some((key) => !['sessionId', 'type', 'status'].includes(key))) return false;
      for (const listener of this.listeners.get(event.sessionId) ?? []) listener.onRelevantResponse?.(Number(event.status));
      return true;
    }
    return false;
  }

  clear(): void {
    this.listeners.clear();
  }
}
