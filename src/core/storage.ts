import type { ProjectState } from '../types/project';

const DB_NAME = 'kapi_studio_db_v2';
const DB_VERSION = 1;
const STORE_DRAFTS = 'project_drafts';
const STORE_BLOBS = 'media_blobs';
const LS_FALLBACK_KEY = 'kapi_studio_draft_fallback_v2';

class UrlRegistry {
  private activeUrls = new Set<string>();

  create(blob: Blob | File): string {
    const url = URL.createObjectURL(blob);
    this.activeUrls.add(url);
    return url;
  }

  isAlive(url?: string): boolean {
    if (!url) return false;
    if (!url.startsWith('blob:')) return true;
    return this.activeUrls.has(url);
  }

  release(url?: string): void {
    if (!url || !url.startsWith('blob:')) return;
    if (this.activeUrls.has(url)) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
      this.activeUrls.delete(url);
    }
  }

  releaseAll(): void {
    this.activeUrls.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    });
    this.activeUrls.clear();
  }

  getActiveCount(): number {
    return this.activeUrls.size;
  }
}

export const urlRegistry = new UrlRegistry();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS);
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export const studioStorage = {
  async saveProjectDraft(project: ProjectState): Promise<void> {
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(project));
    } catch {}

    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_DRAFTS, 'readwrite');
        tx.objectStore(STORE_DRAFTS).put(project, 'main-project');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  },

  async loadProjectDraft(): Promise<ProjectState | null> {
    const db = await openDb();
    if (db) {
      const fromDb = await new Promise<ProjectState | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_DRAFTS, 'readonly');
          const req = tx.objectStore(STORE_DRAFTS).get('main-project');
          req.onsuccess = () => resolve((req.result as ProjectState) || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (fromDb) return fromDb;
    }

    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (raw) return JSON.parse(raw) as ProjectState;
    } catch {}

    return null;
  },

  async deleteProjectDraft(): Promise<void> {
    try {
      localStorage.removeItem(LS_FALLBACK_KEY);
    } catch {}
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_DRAFTS, 'readwrite');
        tx.objectStore(STORE_DRAFTS).delete('main-project');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  },

  async saveMediaBlob(id: string, blob: Blob): Promise<void> {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_BLOBS, 'readwrite');
        tx.objectStore(STORE_BLOBS).put(blob, id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  },

  async getMediaBlob(id: string): Promise<Blob | null> {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_BLOBS, 'readonly');
        const req = tx.objectStore(STORE_BLOBS).get(id);
        req.onsuccess = () => resolve((req.result as Blob) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  },

  async deleteMediaBlob(id: string): Promise<void> {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_BLOBS, 'readwrite');
        tx.objectStore(STORE_BLOBS).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  },

  async clearAllBlobs(): Promise<void> {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_BLOBS, 'readwrite');
        tx.objectStore(STORE_BLOBS).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
};
