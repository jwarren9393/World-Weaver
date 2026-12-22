import { requestPersistentStorage } from './storage';
import { acquireTabLock, type TabLockResult } from './tabLock';
import type {
  BatchStatement,
  DbErrorCode,
  DbSnapshotState,
  DbWorkerRequest,
  DbWorkerResponse,
  SqlRow,
  SqlValue,
  StoragePersistenceState,
} from './types';

type PendingRequest = {
  resolve: (res: DbWorkerResponse) => void;
  reject: (err: Error) => void;
};

export class DbClientError extends Error {
  readonly code: DbErrorCode;

  constructor(code: DbErrorCode, message: string) {
    super(message);
    this.name = 'DbClientError';
    this.code = code;
  }
}

export class DbClient {
  private state: DbSnapshotState = {
    status: 'idle',
    persistence: 'unknown',
    schemaVersion: 0,
    vfs: null,
    errorCode: null,
    errorMessage: null,
  };

  private readonly listeners = new Set<(state: DbSnapshotState) => void>();
  private readonly pending = new Map<string, PendingRequest>();
  private worker: Worker | null = null;
  private tabLock: TabLockResult | null = null;
  private releaseUnsubscribe: (() => void) | null = null;
  private initPromise: Promise<DbSnapshotState> | null = null;
  private reqCounter = 0;
  private initGeneration = 0;
  private visibilityCleanup: (() => void) | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.handlePageUnload);
      window.addEventListener('pageshow', this.handlePageShow);
    }
  }

  private handlePageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) {
      void this.init();
    }
  };

  private handlePageUnload = (): void => {
    this.initGeneration += 1;
    this.initPromise = null;
    this.visibilityCleanup?.();
    this.visibilityCleanup = null;
    this.releaseUnsubscribe?.();
    this.releaseUnsubscribe = null;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const [, entry] of this.pending) {
      entry.reject(new DbClientError('NOT_INITIALIZED', 'Page unloaded.'));
    }
    this.pending.clear();
    if (this.tabLock) {
      if (this.tabLock.acquired) {
        this.tabLock.release();
      } else {
        this.tabLock.close();
      }
      this.tabLock = null;
    }
    this.setState({ status: 'idle', vfs: null });
  };

  getState(): DbSnapshotState {
    return { ...this.state };
  }

  subscribe(listener: (state: DbSnapshotState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(patch: Partial<DbSnapshotState>): void {
    this.state = { ...this.state, ...patch };
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  async init(): Promise<DbSnapshotState> {
    if (this.initPromise) return this.initPromise;
    if (this.state.status === 'ready') return this.getState();

    const p = this.performInit().finally(() => {
      if (this.initPromise === p) {
        this.initPromise = null;
      }
    });
    this.initPromise = p;
    return p;
  }

  async retry(): Promise<DbSnapshotState> {
    await this.close();
    return this.init();
  }

  async requestPersistence(): Promise<StoragePersistenceState> {
    const persistence = await requestPersistentStorage();
    this.setState({ persistence });
    return persistence;
  }

  private releaseTabLock(): void {
    if (!this.tabLock) return;
    if (this.tabLock.acquired) {
      this.tabLock.release();
    } else {
      this.tabLock.close();
    }
    this.tabLock = null;
  }

  private terminateWorker(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  private async performInit(): Promise<DbSnapshotState> {
    const gen = ++this.initGeneration;
    this.setState({
      status: 'initializing',
      errorCode: null,
      errorMessage: null,
    });

    const persistence = await requestPersistentStorage();
    if (gen !== this.initGeneration) return this.getState();
    this.setState({ persistence });

    let lock: TabLockResult;
    try {
      lock = await acquireTabLock();
    } catch (error) {
      if (gen !== this.initGeneration) return this.getState();
      const message = error instanceof Error ? error.message : String(error);
      this.setState({
        status: 'error',
        errorCode: 'LOCK_FAILED',
        errorMessage: message,
      });
      return this.getState();
    }

    if (gen !== this.initGeneration) {
      if (lock.acquired) lock.release();
      else lock.close();
      return this.getState();
    }

    this.tabLock = lock;

    if (!lock.acquired) {
      this.releaseUnsubscribe = lock.onReleased(() => {
        void this.retry();
      });
      if (typeof document !== 'undefined') {
        const onVis = () => {
          if (document.visibilityState === 'visible' && this.state.status === 'locked-other-tab') {
            void this.retry();
          }
        };
        document.addEventListener('visibilitychange', onVis);
        this.visibilityCleanup = () => document.removeEventListener('visibilitychange', onVis);
      }
      this.setState({
        status: 'locked-other-tab',
        errorCode: 'LOCKED_BY_OTHER_TAB',
        errorMessage:
          'World Weaver is already open in another tab. Close the other tab to edit safely here.',
      });
      return this.getState();
    }

    try {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker = worker;

      worker.onmessage = (event: MessageEvent<DbWorkerResponse>) => {
        const res = event.data;
        const entry = this.pending.get(res.id);
        if (!entry) return;
        this.pending.delete(res.id);
        entry.resolve(res);
      };

      worker.onerror = (event: ErrorEvent) => {
        if (this.worker !== worker) return;
        const message = event.message || 'Database worker encountered an unexpected error.';
        for (const [, entry] of this.pending) {
          entry.reject(new DbClientError('WORKER_ERROR', message));
        }
        this.pending.clear();
        this.terminateWorker();
        this.releaseTabLock();
        this.setState({
          status: 'error',
          errorCode: 'WORKER_ERROR',
          errorMessage: message,
        });
      };

      worker.onmessageerror = () => {
        if (this.worker !== worker) return;
        const message = 'Database worker message could not be deserialized.';
        for (const [, entry] of this.pending) {
          entry.reject(new DbClientError('WORKER_ERROR', message));
        }
        this.pending.clear();
      };

      const res = await this.sendRequest({ id: this.nextId(), type: 'init' });
      if (gen !== this.initGeneration) {
        this.terminateWorker();
        this.releaseTabLock();
        return this.getState();
      }
      if (!res.ok) {
        this.terminateWorker();
        this.releaseTabLock();
        this.setState({
          status: 'error',
          errorCode: res.errorCode,
          errorMessage: res.errorMessage,
        });
        return this.getState();
      }

      if (res.type === 'init') {
        this.setState({
          status: 'ready',
          schemaVersion: res.schemaVersion,
          vfs: res.vfs,
          errorCode: null,
          errorMessage: null,
        });
      }
      return this.getState();
    } catch (error) {
      if (gen !== this.initGeneration) return this.getState();
      this.terminateWorker();
      this.releaseTabLock();
      const message = error instanceof Error ? error.message : String(error);
      this.setState({
        status: 'error',
        errorCode: 'WORKER_ERROR',
        errorMessage: message,
      });
      return this.getState();
    }
  }

  private nextId(): string {
    this.reqCounter += 1;
    return `db-${this.reqCounter}`;
  }

  private sendRequest(req: DbWorkerRequest): Promise<DbWorkerResponse> {
    if (!this.worker) {
      return Promise.reject(new DbClientError('NOT_INITIALIZED', 'Database worker is not running.'));
    }
    return new Promise<DbWorkerResponse>((resolve, reject) => {
      this.pending.set(req.id, { resolve, reject });
      try {
        this.worker?.postMessage(req);
      } catch (err) {
        this.pending.delete(req.id);
        reject(
          new DbClientError(
            'WORKER_ERROR',
            err instanceof Error ? err.message : String(err),
          ),
        );
      }
    });
  }

  async query<T extends SqlRow = SqlRow>(sql: string, bind?: SqlValue[]): Promise<T[]> {
    const res = await this.sendRequest({ id: this.nextId(), type: 'query', sql, bind });
    if (!res.ok) {
      throw new DbClientError(res.errorCode, res.errorMessage);
    }
    if (res.type !== 'query') {
      throw new DbClientError('WORKER_ERROR', `Unexpected response type: ${res.type}`);
    }
    return res.rows as T[];
  }

  async exec(sql: string, bind?: SqlValue[]): Promise<number> {
    const res = await this.sendRequest({ id: this.nextId(), type: 'exec', sql, bind });
    if (!res.ok) {
      throw new DbClientError(res.errorCode, res.errorMessage);
    }
    if (res.type !== 'exec') {
      throw new DbClientError('WORKER_ERROR', `Unexpected response type: ${res.type}`);
    }
    return res.changes;
  }

  async batch(statements: BatchStatement[]): Promise<number> {
    const res = await this.sendRequest({ id: this.nextId(), type: 'batch', statements });
    if (!res.ok) {
      throw new DbClientError(res.errorCode, res.errorMessage);
    }
    if (res.type !== 'batch') {
      throw new DbClientError('WORKER_ERROR', `Unexpected response type: ${res.type}`);
    }
    return res.changes;
  }

  async getKv(key: string): Promise<string | null> {
    if (this.state.status !== 'ready') return null;
    const rows = await this.query<{ value: string }>(
      'SELECT value FROM app_kv WHERE key = ? LIMIT 1;',
      [key],
    );
    return rows[0]?.value ?? null;
  }

  async setKv(key: string, value: string): Promise<void> {
    if (this.state.status !== 'ready') return;
    await this.exec(
      `INSERT INTO app_kv (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      [key, value, Date.now()],
    );
  }

  async close(): Promise<void> {
    this.initGeneration += 1;
    this.initPromise = null;
    this.visibilityCleanup?.();
    this.visibilityCleanup = null;
    this.releaseUnsubscribe?.();
    this.releaseUnsubscribe = null;

    if (this.worker) {
      try {
        await Promise.race([
          this.sendRequest({ id: this.nextId(), type: 'close' }),
          new Promise<void>((resolve) => setTimeout(resolve, 500)),
        ]);
      } catch {
        // ignore close errors during teardown
      }
      this.terminateWorker();
    }

    for (const [, entry] of this.pending) {
      entry.reject(new DbClientError('NOT_INITIALIZED', 'Database closed.'));
    }
    this.pending.clear();

    this.releaseTabLock();
    this.setState({ status: 'idle', vfs: null });
  }
}

export const dbClient = new DbClient();
