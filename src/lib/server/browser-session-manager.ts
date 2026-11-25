export class BrowserSessionManager<TSession, TStart> {
  activeSession: TSession | null = null;
  startingSession: Promise<TStart> | null = null;
  recoveryInitialized = false;

  isActive(session: TSession): boolean {
    return this.activeSession === session;
  }

  clear(session?: TSession): TSession | null {
    if (session && this.activeSession !== session) return null;
    const previous = this.activeSession;
    this.activeSession = null;
    return previous;
  }

  begin(starting: Promise<TStart>): Promise<TStart> {
    this.startingSession = starting;
    void starting.finally(() => {
      if (this.startingSession === starting) this.startingSession = null;
    }).catch(() => undefined);
    return starting;
  }
}
