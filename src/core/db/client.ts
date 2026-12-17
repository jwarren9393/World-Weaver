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

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.handlePageUnload);
      window.addEventListener('beforeunload', this.handlePageUnload);
    }
  }

  private handlePageUnload = (): void => {
    void this.close();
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

    this.initPromise = this.performInit().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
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

  private async performInit(): Promise<DbSnapshotState> {
    this.setState({
      status: 'initializing',
      errorCode: null,
      errorMessage: null,
    });

    const persistence = await requestPersistentStorage();
    this.setState({ persistence });

    const lock = await acquireTabLock();
    this.tabLock = lock;

    if (!lock.acquired) {
      this.releaseUnsubscribe = lock.onReleased(() => {
        void this.retry();
      });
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
        const message = event.message || 'Database worker encountered an unexpected error.';
        for (const [, entry] of this.pending) {
          entry.reject(new DbClientError('WORKER_ERROR', message));
        }
        this.pending.clear();
        this.setState({
          status: 'error',
          errorCode: 'WORKER_ERROR',
          errorMessage: message,
        });
      };

      const res = await this.sendRequest({ id: this.nextId(), type: 'init' });
      if (!res.ok) {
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
      this.worker?.postMessage(req);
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
    this.releaseUnsubscribe?.();
    this.releaseUnsubscribe = null;

    if (this.worker) {
      try {
        await this.sendRequest({ id: this.nextId(), type: 'close' });
      } catch {
        // ignore close errors during teardown
      }
      this.worker.terminate();
      this.worker = null;
    }

    for (const [, entry] of this.pending) {
      entry.reject(new DbClientError('NOT_INITIALIZED', 'Database closed.'));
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
  }
}

export const dbClient = new DbClient();
