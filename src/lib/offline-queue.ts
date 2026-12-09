import type { ChecklistTick, JobWithRelations, WindowType } from '@/lib/types';

const DB_NAME = 'project-check-offline';
const DB_VERSION = 1;
const STORE_JOBS = 'cached_jobs';
const STORE_QUEUE = 'write_queue';

export interface OfflineWindowInput {
  position: number;
  location: string;
  type: WindowType;
  width_text: string;
  length_text: string;
  curtain_yards: number | null;
  voile_yards: number | null;
  fabric_code: string | null;
  remarks: string | null;
}

export interface OfflineCreateJobPayload {
  code: string;
  client_name: string;
  phone: string | null;
  address: string | null;
  install_at: string | null;
  measured_by: string | null;
  notes: string | null;
  sewing_machine: boolean;
  extras: string[];
  created_by: string;
  windows: OfflineWindowInput[];
}

export type QueuedWrite =
  | {
      id: string;
      type: 'tick';
      jobId: string;
      itemKey: string;
      ticked: boolean;
      tickedBy: string;
      tickedAt: string;
      createdAt: string;
    }
  | {
      id: string;
      type: 'clear_ticks';
      jobId: string;
      itemKeys: string[];
      tickedBy: string;
      tickedAt: string;
      createdAt: string;
    }
  | {
      id: string;
      type: 'create_job';
      tempId: string;
      payload: OfflineCreateJobPayload;
      createdAt: string;
    };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JOBS)) {
        db.createObjectStore(STORE_JOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function notifyQueueChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('offline-queue-changed'));
  }
}

export async function cacheJob(job: JobWithRelations): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readwrite');
      tx.objectStore(STORE_JOBS).put(job);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage quota/unavailable errors
  }
}

export async function cacheJobs(jobs: JobWithRelations[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readwrite');
      const store = tx.objectStore(STORE_JOBS);
      for (const job of jobs) {
        store.put(job);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function getCachedJob(id: string): Promise<JobWithRelations | null> {
  try {
    const db = await openDb();
    return await new Promise<JobWithRelations | null>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readonly');
      const req = tx.objectStore(STORE_JOBS).get(id);
      req.onsuccess = () => resolve((req.result as JobWithRelations | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function getCachedJobByCode(code: string): Promise<JobWithRelations | null> {
  const all = await getAllCachedJobs();
  return all.find((j) => j.code.toLowerCase() === code.trim().toLowerCase()) ?? null;
}

export async function getAllCachedJobs(): Promise<JobWithRelations[]> {
  try {
    const db = await openDb();
    return await new Promise<JobWithRelations[]>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readonly');
      const req = tx.objectStore(STORE_JOBS).getAll();
      req.onsuccess = () => {
        const list = (req.result as JobWithRelations[]) ?? [];
        list.sort((a, b) => b.created_at.localeCompare(a.created_at));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeCachedJob(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readwrite');
      tx.objectStore(STORE_JOBS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function getPendingQueue(): Promise<QueuedWrite[]> {
  try {
    const db = await openDb();
    return await new Promise<QueuedWrite[]>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => {
        const list = (req.result as QueuedWrite[]) ?? [];
        list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function enqueueTick(params: {
  jobId: string;
  itemKey: string;
  ticked: boolean;
  tickedBy: string;
  tickedAt: string;
}): Promise<void> {
  const db = await openDb();
  const id = `tick:${params.jobId}:${params.itemKey}`;
  const entry: QueuedWrite = {
    id,
    type: 'tick',
    jobId: params.jobId,
    itemKey: params.itemKey,
    ticked: params.ticked,
    tickedBy: params.tickedBy,
    tickedAt: params.tickedAt,
    createdAt: params.tickedAt,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_QUEUE, STORE_JOBS], 'readwrite');
    tx.objectStore(STORE_QUEUE).put(entry);

    const jobStore = tx.objectStore(STORE_JOBS);
    const getReq = jobStore.get(params.jobId);
    getReq.onsuccess = () => {
      const cached = getReq.result as JobWithRelations | undefined;
      if (cached) {
        const ticks: ChecklistTick[] = [...(cached.checklist_ticks ?? [])];
        const idx = ticks.findIndex((t) => t.item_key === params.itemKey);
        const updatedTick: ChecklistTick = {
          job_id: params.jobId,
          item_key: params.itemKey,
          ticked: params.ticked,
          ticked_by: params.tickedBy,
          ticked_at: params.tickedAt,
        };
        if (idx >= 0) {
          ticks[idx] = updatedTick;
        } else {
          ticks.push(updatedTick);
        }
        jobStore.put({ ...cached, checklist_ticks: ticks });
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  notifyQueueChanged();
}

export async function enqueueClearTicks(params: {
  jobId: string;
  itemKeys: string[];
  tickedBy: string;
  tickedAt: string;
}): Promise<void> {
  const db = await openDb();
  const entry: QueuedWrite = {
    id: `clear:${params.jobId}:${params.tickedAt}`,
    type: 'clear_ticks',
    jobId: params.jobId,
    itemKeys: params.itemKeys,
    tickedBy: params.tickedBy,
    tickedAt: params.tickedAt,
    createdAt: params.tickedAt,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_QUEUE, STORE_JOBS], 'readwrite');
    const queueStore = tx.objectStore(STORE_QUEUE);

    // Replace any older per-item tick operations for this job
    const cursorReq = queueStore.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        const val = cursor.value as QueuedWrite;
        if (
          (val.type === 'tick' || val.type === 'clear_ticks') &&
          val.jobId === params.jobId
        ) {
          cursor.delete();
        }
        cursor.continue();
      } else {
        queueStore.put(entry);
      }
    };

    const jobStore = tx.objectStore(STORE_JOBS);
    const getReq = jobStore.get(params.jobId);
    getReq.onsuccess = () => {
      const cached = getReq.result as JobWithRelations | undefined;
      if (cached) {
        const ticks: ChecklistTick[] = params.itemKeys.map((k) => ({
          job_id: params.jobId,
          item_key: k,
          ticked: false,
          ticked_by: params.tickedBy,
          ticked_at: params.tickedAt,
        }));
        jobStore.put({ ...cached, checklist_ticks: ticks });
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  notifyQueueChanged();
}

export async function enqueueCreateJob(
  payload: OfflineCreateJobPayload
): Promise<JobWithRelations> {
  const db = await openDb();
  const tempId = `offline-${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  const cachedJob: JobWithRelations = {
    id: tempId,
    code: payload.code,
    stage: 'measured',
    client_name: payload.client_name,
    phone: payload.phone,
    address: payload.address,
    install_at: payload.install_at,
    measured_by: payload.measured_by,
    notes: payload.notes,
    sewing_machine: payload.sewing_machine,
    extras: payload.extras,
    quote_ref: null,
    created_by: payload.created_by,
    created_at: now,
    updated_at: now,
    windows: payload.windows.map((w, idx) => ({
      ...w,
      id: `${tempId}-w-${idx}`,
      job_id: tempId,
    })),
    checklist_ticks: [],
  };

  const entry: QueuedWrite = {
    id: `create:${tempId}`,
    type: 'create_job',
    tempId,
    payload,
    createdAt: now,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_QUEUE, STORE_JOBS], 'readwrite');
    tx.objectStore(STORE_QUEUE).put(entry);
    tx.objectStore(STORE_JOBS).put(cachedJob);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  notifyQueueChanged();
  return cachedJob;
}

async function deleteQueueItem(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function syncOfflineQueue(): Promise<{ synced: number; failed: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }

  const queue = await getPendingQueue();
  let synced = 0;
  let failed = 0;

  for (const item of queue) {
    try {
      if (item.type === 'tick') {
        const response = await fetch(`/api/jobs/${item.jobId}/checklist`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ticks: [
              {
                item_key: item.itemKey,
                ticked: item.ticked,
                ticked_at: item.tickedAt,
              },
            ],
          }),
        });
        if (!response.ok) {
          const result = await response.json();
          throw new Error(result.error || 'Unable to sync checklist update.');
        }
        await deleteQueueItem(item.id);
        synced += 1;
      } else if (item.type === 'clear_ticks') {
        const response = await fetch(`/api/jobs/${item.jobId}/checklist`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ticks: item.itemKeys.map((item_key) => ({
              item_key,
              ticked: false,
              ticked_at: item.tickedAt,
            })),
          }),
        });
        if (!response.ok) {
          const result = await response.json();
          throw new Error(result.error || 'Unable to sync checklist update.');
        }
        await deleteQueueItem(item.id);
        synced += 1;
      } else if (item.type === 'create_job') {
        const response = await fetch('/api/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload),
        });
        if (!response.ok) {
          const result = await response.json();
          throw new Error(result.error || 'Unable to sync offline job.');
        }

        await removeCachedJob(item.tempId);
        await deleteQueueItem(item.id);
        synced += 1;
      }
    } catch {
      failed += 1;
    }
  }

  if (synced > 0) {
    notifyQueueChanged();
  }

  return { synced, failed };
}
