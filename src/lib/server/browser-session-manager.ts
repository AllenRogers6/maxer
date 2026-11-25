export class BrowserSessionManager<TSession, TStart> {
  private currentSession: TSession | null = null;
  private currentStart: Promise<TStart> | null = null;
  private recoveryComplete = false;

  get activeSession(): TSession | null {
    return this.currentSession;
  }

  set activeSession(session: TSession | null) {
    this.currentSession = session;
  }

  get startingSession(): Promise<TStart> | null {
    return this.currentStart;
  }

  set startingSession(starting: Promise<TStart> | null) {
    this.currentStart = starting;
  }

  get recoveryInitialized(): boolean {
    return this.recoveryComplete;
  }

  set recoveryInitialized(initialized: boolean) {
    this.recoveryComplete = initialized;
  }

  isActive(session: TSession): boolean {
    return this.currentSession === session;
  }

  clear(session?: TSession): TSession | null {
    if (session && this.currentSession !== session) return null;
    const previous = this.currentSession;
    this.currentSession = null;
    return previous;
  }

  begin(starting: Promise<TStart>): Promise<TStart> {
    this.currentStart = starting;
    void starting.finally(() => {
      if (this.currentStart === starting) this.currentStart = null;
    }).catch(() => undefined);
    return starting;
  }
}
