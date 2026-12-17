import { useEffect, useState } from 'react';
import type { BatchOperationDebugInfo } from './firebase';

export type SyncHealthStatus = 'synced' | 'pending' | 'error';

export type QueuedOperationKind =
  | 'save_order_transaction'
  | 'close_sale_transaction'
  | 'emit_fiscal'
  | 'staff_mutation'
  | 'store_mutation';

export interface SyncErrorRecord {
  id: string;
  timestampISO: string;
  operationType: string;
  collection: string;
  path: string | null;
  code: string;
  message: string;
  friendlyMessage: string;
  stageLabel?: string;
  payloadSummary?: Record<string, unknown>;
  batchOperations?: BatchOperationDebugInfo[];
}

export interface QueuedOperation {
  id: string;
  kind: QueuedOperationKind;
  label: string;
  shopId: string;
  uid: string;
  createdAtISO: string;
  attempts: number;
  status: 'pending' | 'error';
  failedStage?: string;
  lastError?: string;
  payload: Record<string, unknown>;
}

export interface SyncQueueState {
  queue: QueuedOperation[];
  errorHistory: SyncErrorRecord[];
  lastError: SyncErrorRecord | null;
  lastSyncedAtISO: string | null;
}

const SYNC_QUEUE_STORAGE_KEY = 'ideal_otica_sync_queue_v1';
const DRAFT_STORAGE_PREFIX = 'ideal_otica_draft_v1:';
const MAX_ERROR_HISTORY = 50;
const MAX_QUEUE_ITEMS = 40;

const emptyState: SyncQueueState = {
  queue: [],
  errorHistory: [],
  lastError: null,
  lastSyncedAtISO: null,
};

let memoryState: SyncQueueState | null = null;
const listeners = new Set<() => void>();

function safeReadStorage(): SyncQueueState {
  if (memoryState) return memoryState;
  if (typeof window === 'undefined') {
    memoryState = { ...emptyState };
    return memoryState;
  }
  try {
    const raw = window.localStorage.getItem(SYNC_QUEUE_STORAGE_KEY);
    if (!raw) {
      memoryState = { ...emptyState };
      return memoryState;
    }
    const parsed = JSON.parse(raw) as Partial<SyncQueueState>;
    memoryState = {
      queue: Array.isArray(parsed.queue) ? parsed.queue.slice(0, MAX_QUEUE_ITEMS) : [],
      errorHistory: Array.isArray(parsed.errorHistory)
        ? parsed.errorHistory.slice(0, MAX_ERROR_HISTORY)
        : [],
      lastError: parsed.lastError ?? null,
      lastSyncedAtISO: typeof parsed.lastSyncedAtISO === 'string' ? parsed.lastSyncedAtISO : null,
    };
    return memoryState;
  } catch {
    memoryState = { ...emptyState };
    return memoryState;
  }
}

function persistAndNotify(next: SyncQueueState): void {
  memoryState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SYNC_QUEUE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignora indisponibilidade ou cota de localStorage
    }
  }
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignora erro de listener individual
    }
  });
}

export function getSyncQueueState(): SyncQueueState {
  return safeReadStorage();
}

export function getOverallSyncStatus(state: SyncQueueState = safeReadStorage()): SyncHealthStatus {
  if (state.queue.some((q) => q.status === 'error')) return 'error';
  if (state.queue.length > 0) return 'pending';
  return 'synced';
}

export function subscribeSyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSyncQueueState(): SyncQueueState & { overallStatus: SyncHealthStatus } {
  const [state, setState] = useState<SyncQueueState>(() => getSyncQueueState());

  useEffect(() => {
    const update = () => setState({ ...getSyncQueueState() });
    const unsub = subscribeSyncState(update);
    const onStorage = (e: StorageEvent) => {
      if (e.key === SYNC_QUEUE_STORAGE_KEY) {
        memoryState = null;
        update();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return {
    ...state,
    overallStatus: getOverallSyncStatus(state),
  };
}

export function recordSyncSuccess(): void {
  const cur = safeReadStorage();
  persistAndNotify({
    ...cur,
    lastSyncedAtISO: new Date().toISOString(),
  });
}

export function recordDatabaseError(record: Omit<SyncErrorRecord, 'id' | 'timestampISO'>): SyncErrorRecord {
  const cur = safeReadStorage();
  const entry: SyncErrorRecord = {
    ...record,
    id: `dberr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestampISO: new Date().toISOString(),
  };
  persistAndNotify({
    ...cur,
    lastError: entry,
    errorHistory: [entry, ...cur.errorHistory].slice(0, MAX_ERROR_HISTORY),
  });
  return entry;
}

export function enqueueSyncOperation(
  op: Omit<QueuedOperation, 'id' | 'createdAtISO' | 'attempts'>
): QueuedOperation {
  const cur = safeReadStorage();
  const created: QueuedOperation = {
    ...op,
    id: `syncq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    createdAtISO: new Date().toISOString(),
    attempts: 1,
  };
  persistAndNotify({
    ...cur,
    queue: [created, ...cur.queue].slice(0, MAX_QUEUE_ITEMS),
  });
  return created;
}

export function updateQueuedOperationStatus(
  opId: string,
  patch: Partial<Pick<QueuedOperation, 'status' | 'attempts' | 'failedStage' | 'lastError'>>
): void {
  const cur = safeReadStorage();
  const nextQueue = cur.queue.map((item) =>
    item.id === opId ? { ...item, ...patch } : item
  );
  persistAndNotify({
    ...cur,
    queue: nextQueue,
  });
}

export function removeQueuedOperation(opId: string): void {
  const cur = safeReadStorage();
  persistAndNotify({
    ...cur,
    queue: cur.queue.filter((item) => item.id !== opId),
    lastSyncedAtISO: new Date().toISOString(),
  });
}

export function clearErrorHistory(): void {
  const cur = safeReadStorage();
  persistAndNotify({
    ...cur,
    lastError: null,
    errorHistory: [],
  });
}

export interface StoredDraftEnvelope<T> {
  savedAtISO: string;
  data: T;
}

export const draftStorage = {
  save<T>(scopeKey: string, data: T): string {
    const savedAtISO = new Date().toISOString();
    if (typeof window === 'undefined') return savedAtISO;
    try {
      const envelope: StoredDraftEnvelope<T> = { savedAtISO, data };
      window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}${scopeKey}`, JSON.stringify(envelope));
    } catch {
      // Ignora erro de cota
    }
    return savedAtISO;
  },
  load<T>(scopeKey: string): StoredDraftEnvelope<T> | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${scopeKey}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as StoredDraftEnvelope<T>;
      if (!parsed || typeof parsed.savedAtISO !== 'string' || parsed.data === undefined) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  },
  clear(scopeKey: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(`${DRAFT_STORAGE_PREFIX}${scopeKey}`);
    } catch {
      // Ignora erro
    }
  },
};

export function formatShortTimeFromISO(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
