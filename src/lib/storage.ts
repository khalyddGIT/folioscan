import type { ProjectFolder, ScanDocument } from '../types/scanner';

const DB_NAME = 'folioscan_library_v1';
const DB_VERSION = 1;
const STORE_FOLDERS = 'folders';
const STORE_DOCUMENTS = 'documents';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOCUMENTS)) {
        db.createObjectStore(STORE_DOCUMENTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

function putInStore<T>(db: IDBDatabase, storeName: string, value: T): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function deleteFromStore(db: IDBDatabase, storeName: string, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export const DEFAULT_FOLDER_ID = 'folder-general';

export async function loadLibrary(): Promise<{
  folders: ProjectFolder[];
  documents: ScanDocument[];
}> {
  const db = await openDb();
  let folders = await getAllFromStore<ProjectFolder>(db, STORE_FOLDERS);
  const documents = await getAllFromStore<ScanDocument>(db, STORE_DOCUMENTS);

  if (folders.length === 0) {
    const defaultFolder: ProjectFolder = {
      id: DEFAULT_FOLDER_ID,
      name: 'General',
      accent: '#0057FF',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await putInStore(db, STORE_FOLDERS, defaultFolder);
    folders = [defaultFolder];
  }

  folders.sort((a, b) => b.updatedAt - a.updatedAt);
  documents.sort((a, b) => b.updatedAt - a.updatedAt);
  return { folders, documents };
}

export async function saveFolder(folder: ProjectFolder): Promise<void> {
  const db = await openDb();
  await putInStore(db, STORE_FOLDERS, folder);
}

export async function deleteFolderAndDocs(folderId: string): Promise<void> {
  const db = await openDb();
  const docs = await getAllFromStore<ScanDocument>(db, STORE_DOCUMENTS);
  for (const doc of docs) {
    if (doc.folderId === folderId) {
      await deleteFromStore(db, STORE_DOCUMENTS, doc.id);
    }
  }
  await deleteFromStore(db, STORE_FOLDERS, folderId);
}

export async function saveDocument(doc: ScanDocument): Promise<void> {
  const db = await openDb();
  await putInStore(db, STORE_DOCUMENTS, doc);
}

export async function deleteDocument(docId: string): Promise<void> {
  const db = await openDb();
  await deleteFromStore(db, STORE_DOCUMENTS, docId);
}
