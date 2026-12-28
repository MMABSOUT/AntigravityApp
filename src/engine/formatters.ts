import type { CellValue, ColumnType, DataRow, SortDirection } from '../types/dataset';

const ISO_DATE_REGEX =
  /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const SLASH_YMD_REGEX = /^\d{4}\/\d{1,2}\/\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;
const SLASH_MDY_REGEX = /^\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;
const NUMERIC_STRING_REGEX = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const LEADING_ZERO_INT_REGEX = /^[+-]?0\d+$/;

const TRUE_TOKENS = new Set(['true', 'yes', 'y']);
const FALSE_TOKENS = new Set(['false', 'no', 'n']);

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exp;
  return `${value >= 100 || exp === 0 ? value.toFixed(0) : value.toFixed(value >= 10 ? 1 : 2)} ${units[exp]}`;
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Number.isInteger(value)) {
    return value.toLocaleString('en-US');
  }
  const abs = Math.abs(value);
  const maxFrac = abs >= 100 ? 2 : abs >= 1 ? 3 : 4;
  return value.toLocaleString('en-US', { maximumFractionDigits: maxFrac });
}

export function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  const timestamp = date.getTime();
  if (Number.isNaN(timestamp)) return 'Unknown';

  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function estimateMemoryBytes(rows: DataRow[], columns: string[]): number {
  const sampleSize = Math.min(rows.length, 500);
  if (sampleSize === 0) {
    return columns.reduce((acc, col) => acc + col.length * 2 + 16, 0);
  }

  let sampleBytes = 0;
  for (let i = 0; i < sampleSize; i++) {
    const row = rows[i];
    let rowBytes = 48; // JS object overhead
    for (let c = 0; c < columns.length; c++) {
      const value = row[columns[c]];
      rowBytes += 16; // slot pointer
      if (typeof value === 'string') {
        rowBytes += 24 + value.length * 2;
      } else if (typeof value === 'number') {
        rowBytes += 8;
      } else if (typeof value === 'boolean') {
        rowBytes += 4;
      }
    }
    sampleBytes += rowBytes;
  }

  const keyBytes = columns.reduce((acc, col) => acc + col.length * 2 + 32, 0);
  return Math.round((sampleBytes / sampleSize) * rows.length) + keyBytes;
}

export function estimateStorageBytes(rows: DataRow[]): number {
  try {
    return new TextEncoder().encode(JSON.stringify(rows)).byteLength;
  } catch {
    return estimateMemoryBytes(rows, rows[0] ? Object.keys(rows[0]) : []);
  }
}

export function isNullishCell(value: CellValue): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string' && value.trim() === '') return true;
  return false;
}

export function parseNumericValue(value: CellValue): number | null {
  if (value === null || typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  const trimmed = value.trim();
  if (!trimmed) return null;
  if (LEADING_ZERO_INT_REGEX.test(trimmed)) return null;
  if (!NUMERIC_STRING_REGEX.test(trimmed)) return null;

  const parsed = Number(trimmed.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseBooleanValue(value: CellValue): boolean | null {
  if (value === null || typeof value === 'number') return null;
  if (typeof value === 'boolean') return value;

  const normalized = value.trim().toLowerCase();
  if (TRUE_TOKENS.has(normalized)) return true;
  if (FALSE_TOKENS.has(normalized)) return false;
  return null;
}

export function parseDateTimestamp(value: CellValue): number | null {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (
    !ISO_DATE_REGEX.test(trimmed) &&
    !SLASH_YMD_REGEX.test(trimmed) &&
    !SLASH_MDY_REGEX.test(trimmed)
  ) {
    return null;
  }

  const timestamp = Date.parse(trimmed);
  return Number.isNaN(timestamp) ? null : timestamp;
}

export function isValueConformingToType(value: CellValue, type: ColumnType): boolean {
  if (isNullishCell(value)) return true;
  switch (type) {
    case 'numeric':
      return parseNumericValue(value) !== null;
    case 'boolean':
      return parseBooleanValue(value) !== null;
    case 'date':
      return parseDateTimestamp(value) !== null;
    case 'categorical':
      return true;
  }
}

export function formatCellValue(value: CellValue, type: ColumnType): string {
  if (isNullishCell(value)) return '';
  if (type === 'numeric') {
    const num = parseNumericValue(value);
    return num !== null ? formatNumber(num) : String(value);
  }
  if (type === 'boolean') {
    const bool = parseBooleanValue(value);
    return bool !== null ? (bool ? 'true' : 'false') : String(value);
  }
  if (type === 'date') {
    const ts = parseDateTimestamp(value);
    if (ts !== null) {
      const date = new Date(ts);
      const raw = String(value);
      const hasTime = raw.includes('T') || raw.includes(':');
      if (hasTime) {
        return date.toISOString().replace('T', ' ').slice(0, 19);
      }
      return date.toISOString().slice(0, 10);
    }
    return String(value);
  }
  return String(value);
}

const naturalCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function compareValues(
  a: CellValue,
  b: CellValue,
  type: ColumnType,
  direction: SortDirection,
): number {
  const aNull = isNullishCell(a);
  const bNull = isNullishCell(b);
  if (aNull && bNull) return 0;
  // Always keep missing/null values at the bottom regardless of sort direction
  if (aNull) return 1;
  if (bNull) return -1;

  const mult = direction === 'asc' ? 1 : -1;

  if (type === 'numeric') {
    const numA = parseNumericValue(a);
    const numB = parseNumericValue(b);
    if (numA !== null && numB !== null) return (numA - numB) * mult;
    if (numA !== null) return -1;
    if (numB !== null) return 1;
  }

  if (type === 'boolean') {
    const boolA = parseBooleanValue(a);
    const boolB = parseBooleanValue(b);
    if (boolA !== null && boolB !== null) return (Number(boolA) - Number(boolB)) * mult;
    if (boolA !== null) return -1;
    if (boolB !== null) return 1;
  }

  if (type === 'date') {
    const tsA = parseDateTimestamp(a);
    const tsB = parseDateTimestamp(b);
    if (tsA !== null && tsB !== null) return (tsA - tsB) * mult;
    if (tsA !== null) return -1;
    if (tsB !== null) return 1;
  }

  return naturalCollator.compare(String(a), String(b)) * mult;
}
