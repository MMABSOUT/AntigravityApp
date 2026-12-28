import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ColumnType,
  DataRow,
  DatasetMetadata,
  InsightAnnotation,
  LoadedDataset,
  SavedFilterView,
  SortDirection,
  StorageSummary,
  WorkspaceNote,
} from '../types/dataset';
import { createId } from '../engine/formatters';

const DB_NAME = 'antigravity-eda-workspace';
const DB_VERSION = 2;
const ACTIVE_DATASET_KEY = 'activeDatasetId';

interface DatasetRowsRecord {
  datasetId: string;
  rows: DataRow[];
}

interface WorkspaceStateRecord {
  key: string;
  value: unknown;
}

interface EdaWorkspaceDB extends DBSchema {
  datasets: {
    key: string;
    value: DatasetMetadata;
    indexes: { 'by-updatedAt': string };
  };
  datasetRows: {
    key: string;
    value: DatasetRowsRecord;
  };
  filterViews: {
    key: string;
    value: SavedFilterView;
    indexes: { 'by-datasetId': string };
  };
  notes: {
    key: string;
    value: WorkspaceNote;
    indexes: { 'by-datasetId': string };
  };
  insightAnnotations: {
    key: string;
    value: InsightAnnotation;
    indexes: { 'by-datasetId': string };
  };
  workspaceState: {
    key: string;
    value: WorkspaceStateRecord;
  };
}

export class StorageError extends Error {
  readonly code: 'QUOTA_EXCEEDED' | 'UNAVAILABLE' | 'UNKNOWN';

  constructor(message: string, code: 'QUOTA_EXCEEDED' | 'UNAVAILABLE' | 'UNKNOWN' = 'UNKNOWN') {
    super(message);
    this.name = 'StorageError';
    this.code = code;
  }
}

let dbPromise: Promise<IDBPDatabase<EdaWorkspaceDB>> | null = null;

function mapStorageError(err: unknown, action: string): StorageError {
  if (err instanceof StorageError) return err;
  if (err instanceof DOMException && err.name === 'QuotaExceededError') {
    return new StorageError(
      'Browser storage quota exceeded. Delete unused saved datasets to free space.',
      'QUOTA_EXCEEDED',
    );
  }
  const msg = err instanceof Error ? err.message : String(err);
  return new StorageError(`IndexedDB error while trying to ${action}: ${msg}`, 'UNKNOWN');
}

function getDB(): Promise<IDBPDatabase<EdaWorkspaceDB>> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new StorageError(
        'IndexedDB is unavailable in this browser context. Data cannot persist across refreshes.',
        'UNAVAILABLE',
      ),
    );
  }

  if (!dbPromise) {
    dbPromise = openDB<EdaWorkspaceDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('datasets')) {
          const store = db.createObjectStore('datasets', { keyPath: 'id' });
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('datasetRows')) {
          db.createObjectStore('datasetRows', { keyPath: 'datasetId' });
        }
        if (!db.objectStoreNames.contains('filterViews')) {
          const views = db.createObjectStore('filterViews', { keyPath: 'id' });
          views.createIndex('by-datasetId', 'datasetId');
        }
        if (!db.objectStoreNames.contains('notes')) {
          const notes = db.createObjectStore('notes', { keyPath: 'id' });
          notes.createIndex('by-datasetId', 'datasetId');
        }
        if (!db.objectStoreNames.contains('insightAnnotations')) {
          const annotations = db.createObjectStore('insightAnnotations', { keyPath: 'id' });
          annotations.createIndex('by-datasetId', 'datasetId');
        }
        if (!db.objectStoreNames.contains('workspaceState')) {
          db.createObjectStore('workspaceState', { keyPath: 'key' });
        }
      },
      blocked() {
        console.warn('IndexedDB upgrade blocked by another open tab.');
      },
    }).catch((err) => {
      dbPromise = null;
      throw mapStorageError(err, 'open database');
    });
  }

  return dbPromise;
}

export async function listDatasets(): Promise<DatasetMetadata[]> {
  try {
    const db = await getDB();
    const items = await db.getAll('datasets');
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    throw mapStorageError(err, 'list datasets');
  }
}

export async function loadDataset(id: string): Promise<LoadedDataset | null> {
  try {
    const db = await getDB();
    const tx = db.transaction(['datasets', 'datasetRows'], 'readonly');
    const [metadata, rowsRecord] = await Promise.all([
      tx.objectStore('datasets').get(id),
      tx.objectStore('datasetRows').get(id),
    ]);
    await tx.done;
    if (!metadata || !rowsRecord) return null;
    return { metadata, rows: rowsRecord.rows };
  } catch (err) {
    throw mapStorageError(err, 'load dataset');
  }
}

export async function saveDataset(dataset: LoadedDataset): Promise<DatasetMetadata> {
  try {
    const db = await getDB();
    const now = new Date().toISOString();
    const metadata: DatasetMetadata = {
      ...dataset.metadata,
      updatedAt: now,
    };

    const tx = db.transaction(['datasets', 'datasetRows', 'workspaceState'], 'readwrite');
    await Promise.all([
      tx.objectStore('datasets').put(metadata),
      tx.objectStore('datasetRows').put({ datasetId: metadata.id, rows: dataset.rows }),
      tx.objectStore('workspaceState').put({ key: ACTIVE_DATASET_KEY, value: metadata.id }),
    ]);
    await tx.done;
    return metadata;
  } catch (err) {
    throw mapStorageError(err, 'save dataset');
  }
}

export async function renameDataset(id: string, rawName: string): Promise<DatasetMetadata | null> {
  const name = rawName.trim();
  if (!name) {
    throw new StorageError('Dataset name cannot be empty.');
  }

  try {
    const db = await getDB();
    const existing = await db.get('datasets', id);
    if (!existing) return null;
    const updated: DatasetMetadata = {
      ...existing,
      name,
      updatedAt: new Date().toISOString(),
    };
    await db.put('datasets', updated);
    return updated;
  } catch (err) {
    throw mapStorageError(err, 'rename dataset');
  }
}

export async function updateColumnOverride(
  datasetId: string,
  columnName: string,
  overrideType: ColumnType | null,
): Promise<DatasetMetadata | null> {
  try {
    const db = await getDB();
    const existing = await db.get('datasets', datasetId);
    if (!existing) return null;

    const nextOverrides = { ...existing.columnOverrides };
    if (overrideType === null) {
      delete nextOverrides[columnName];
    } else {
      nextOverrides[columnName] = overrideType;
    }

    const updated: DatasetMetadata = {
      ...existing,
      columnOverrides: nextOverrides,
      updatedAt: new Date().toISOString(),
    };
    await db.put('datasets', updated);
    return updated;
  } catch (err) {
    throw mapStorageError(err, 'save column type override');
  }
}

export async function deleteDataset(id: string): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction(
      ['datasets', 'datasetRows', 'filterViews', 'notes', 'insightAnnotations', 'workspaceState'],
      'readwrite',
    );

    const viewKeys = await tx.objectStore('filterViews').index('by-datasetId').getAllKeys(id);
    const noteKeys = await tx.objectStore('notes').index('by-datasetId').getAllKeys(id);
    const annotationKeys = await tx
      .objectStore('insightAnnotations')
      .index('by-datasetId')
      .getAllKeys(id);
    const activeState = await tx.objectStore('workspaceState').get(ACTIVE_DATASET_KEY);

    await Promise.all([
      tx.objectStore('datasets').delete(id),
      tx.objectStore('datasetRows').delete(id),
      ...viewKeys.map((key) => tx.objectStore('filterViews').delete(key)),
      ...noteKeys.map((key) => tx.objectStore('notes').delete(key)),
      ...annotationKeys.map((key) => tx.objectStore('insightAnnotations').delete(key)),
      activeState?.value === id
        ? tx.objectStore('workspaceState').delete(ACTIVE_DATASET_KEY)
        : Promise.resolve(),
    ]);

    await tx.done;
  } catch (err) {
    throw mapStorageError(err, 'delete dataset');
  }
}

export async function listFilterViews(datasetId: string): Promise<SavedFilterView[]> {
  try {
    const db = await getDB();
    const views = await db.getAllFromIndex('filterViews', 'by-datasetId', datasetId);
    return views.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    throw mapStorageError(err, 'list saved filter views');
  }
}

export async function saveFilterView(input: {
  id?: string;
  datasetId: string;
  name: string;
  searchQuery: string;
  sortColumn: string | null;
  sortDirection: SortDirection | null;
}): Promise<SavedFilterView> {
  const name = input.name.trim();
  if (!name) {
    throw new StorageError('Filter view name cannot be empty.');
  }

  try {
    const db = await getDB();
    const now = new Date().toISOString();
    const existing = input.id ? await db.get('filterViews', input.id) : undefined;
    const view: SavedFilterView = {
      id: existing?.id ?? input.id ?? createId('view'),
      datasetId: input.datasetId,
      name,
      searchQuery: input.searchQuery,
      sortColumn: input.sortColumn,
      sortDirection: input.sortDirection,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await db.put('filterViews', view);
    return view;
  } catch (err) {
    throw mapStorageError(err, 'save filter view');
  }
}

export async function deleteFilterView(id: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('filterViews', id);
  } catch (err) {
    throw mapStorageError(err, 'delete filter view');
  }
}

export async function listNotes(datasetId: string): Promise<WorkspaceNote[]> {
  try {
    const db = await getDB();
    const notes = await db.getAllFromIndex('notes', 'by-datasetId', datasetId);
    return notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    throw mapStorageError(err, 'list notes');
  }
}

export async function saveNote(input: {
  id?: string;
  datasetId: string;
  title: string;
  content: string;
}): Promise<WorkspaceNote> {
  const title = input.title.trim() || 'Untitled Note';
  try {
    const db = await getDB();
    const now = new Date().toISOString();
    const existing = input.id ? await db.get('notes', input.id) : undefined;
    const note: WorkspaceNote = {
      id: existing?.id ?? input.id ?? createId('note'),
      datasetId: input.datasetId,
      title,
      content: input.content,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await db.put('notes', note);
    return note;
  } catch (err) {
    throw mapStorageError(err, 'save note');
  }
}

export async function deleteNote(id: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('notes', id);
  } catch (err) {
    throw mapStorageError(err, 'delete note');
  }
}

export async function listInsightAnnotations(datasetId: string): Promise<InsightAnnotation[]> {
  try {
    const db = await getDB();
    return await db.getAllFromIndex('insightAnnotations', 'by-datasetId', datasetId);
  } catch (err) {
    throw mapStorageError(err, 'list insight annotations');
  }
}

export async function saveInsightAnnotation(input: {
  datasetId: string;
  insightId: string;
  pinned: boolean;
  note: string;
}): Promise<InsightAnnotation | null> {
  const id = `${input.datasetId}::${input.insightId}`;
  const trimmedNote = input.note.trim();

  try {
    const db = await getDB();
    if (!input.pinned && !trimmedNote) {
      await db.delete('insightAnnotations', id);
      return null;
    }

    const record: InsightAnnotation = {
      id,
      datasetId: input.datasetId,
      insightId: input.insightId,
      pinned: input.pinned,
      note: trimmedNote,
      updatedAt: new Date().toISOString(),
    };
    await db.put('insightAnnotations', record);
    return record;
  } catch (err) {
    throw mapStorageError(err, 'save insight annotation');
  }
}

export async function deleteInsightAnnotation(id: string): Promise<void> {
  try {
    const db = await getDB();
    await db.delete('insightAnnotations', id);
  } catch (err) {
    throw mapStorageError(err, 'delete insight annotation');
  }
}

export async function getActiveDatasetId(): Promise<string | null> {
  try {
    const db = await getDB();
    const record = await db.get('workspaceState', ACTIVE_DATASET_KEY);
    return typeof record?.value === 'string' ? record.value : null;
  } catch {
    return null;
  }
}

export async function setActiveDatasetId(id: string | null): Promise<void> {
  try {
    const db = await getDB();
    if (id === null) {
      await db.delete('workspaceState', ACTIVE_DATASET_KEY);
    } else {
      await db.put('workspaceState', { key: ACTIVE_DATASET_KEY, value: id });
    }
  } catch (err) {
    throw mapStorageError(err, 'persist active dataset selection');
  }
}

export async function getDatasetCounts(
  datasetId: string,
): Promise<{ viewCount: number; noteCount: number }> {
  try {
    const db = await getDB();
    const tx = db.transaction(['filterViews', 'notes'], 'readonly');
    const [viewCount, noteCount] = await Promise.all([
      tx.objectStore('filterViews').index('by-datasetId').count(datasetId),
      tx.objectStore('notes').index('by-datasetId').count(datasetId),
    ]);
    await tx.done;
    return { viewCount, noteCount };
  } catch {
    return { viewCount: 0, noteCount: 0 };
  }
}

export async function getStorageSummary(): Promise<StorageSummary> {
  const datasets = await listDatasets();
  const datasetTotalBytes = datasets.reduce((sum, ds) => sum + (ds.storageBytes || 0), 0);

  let usedBytes = datasetTotalBytes;
  let quotaBytes: number | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.usage === 'number' && estimate.usage > 0) {
        usedBytes = estimate.usage;
      }
      if (typeof estimate.quota === 'number' && estimate.quota > 0) {
        quotaBytes = estimate.quota;
      }
    } catch {
      // Gracefully fall back to serialized dataset byte total
    }
  }

  return { usedBytes, quotaBytes, datasetTotalBytes };
}
