export type ColumnType = 'numeric' | 'categorical' | 'boolean' | 'date';

export type DataFormat = 'csv' | 'tsv' | 'json' | 'xlsx' | 'sample';

export type SortDirection = 'asc' | 'desc';

export type CellValue = string | number | boolean | null;

export type DataRow = Record<string, CellValue>;

export interface ColumnSchema {
  name: string;
  inferredType: ColumnType;
  confidence: number;
  nullCount: number;
  nullPct: number;
  uniqueCount: number;
  nonNullCount: number;
  mixedTypeCount: number;
  sampleValues: string[];
  warnings: string[];
}

export interface DatasetMetadata {
  id: string;
  name: string;
  sourceFileName: string;
  format: DataFormat;
  sheetName?: string;
  rowCount: number;
  columnCount: number;
  memoryBytes: number;
  storageBytes: number;
  schema: ColumnSchema[];
  columnOverrides: Record<string, ColumnType>;
  warnings: string[];
  createdAt: string;
  updatedAt: string;
  isSample?: boolean;
}

export interface LoadedDataset {
  metadata: DatasetMetadata;
  rows: DataRow[];
}

export interface SavedFilterView {
  id: string;
  datasetId: string;
  name: string;
  searchQuery: string;
  sortColumn: string | null;
  sortDirection: SortDirection | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceNote {
  id: string;
  datasetId: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface StorageSummary {
  usedBytes: number;
  quotaBytes: number | null;
  datasetTotalBytes: number;
}

export interface InsightAnnotation {
  id: string;
  datasetId: string;
  insightId: string;
  pinned: boolean;
  note: string;
  updatedAt: string;
}

