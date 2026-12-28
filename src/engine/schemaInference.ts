import type { CellValue, ColumnSchema, ColumnType, DataRow } from '../types/dataset';
import {
  isNullishCell,
  parseBooleanValue,
  parseDateTimestamp,
  parseNumericValue,
} from './formatters';

const MAX_INFERENCE_ROWS = 2000;
const BOOLEAN_THRESHOLD = 0.95;
const NUMERIC_THRESHOLD = 0.85;
const DATE_THRESHOLD = 0.85;

export function sanitizeHeaders(rawHeaders: string[]): {
  headers: string[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const used = new Map<string, number>();
  let renamedEmptyCount = 0;
  let deduplicatedCount = 0;

  const headers = rawHeaders.map((raw, index) => {
    const trimmed = String(raw ?? '').replace(/^\uFEFF/, '').trim();
    let base = trimmed;
    if (!base) {
      base = `column_${index + 1}`;
      renamedEmptyCount++;
    }

    const existingCount = used.get(base) ?? 0;
    used.set(base, existingCount + 1);
    if (existingCount === 0) {
      return base;
    }

    deduplicatedCount++;
    let suffix = existingCount + 1;
    let candidate = `${base}_${suffix}`;
    while (used.has(candidate)) {
      suffix++;
      candidate = `${base}_${suffix}`;
    }
    used.set(candidate, 1);
    return candidate;
  });

  if (renamedEmptyCount > 0) {
    warnings.push(
      `Renamed ${renamedEmptyCount} unnamed column header${renamedEmptyCount === 1 ? '' : 's'} to column_<index>.`,
    );
  }
  if (deduplicatedCount > 0) {
    warnings.push(
      `Deduplicated ${deduplicatedCount} duplicate column header${deduplicatedCount === 1 ? '' : 's'} with numeric suffixes.`,
    );
  }

  return { headers, warnings };
}

export function normalizeCellValue(raw: unknown): CellValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const isMidnightUtc =
      raw.getUTCHours() === 0 &&
      raw.getUTCMinutes() === 0 &&
      raw.getUTCSeconds() === 0 &&
      raw.getUTCMilliseconds() === 0;
    return isMidnightUtc ? raw.toISOString().slice(0, 10) : raw.toISOString();
  }
  if (typeof raw === 'object') {
    try {
      const json = JSON.stringify(raw);
      return json === '{}' || json === '[]' ? null : json;
    } catch {
      return '[unserializable object]';
    }
  }
  const str = String(raw).trim();
  return str === '' ? null : str;
}

export function inferColumnSchema(name: string, rows: DataRow[]): ColumnSchema {
  let nullCount = 0;
  let nonNullCount = 0;
  const uniqueValues = new Set<string>();
  const sampleValues: string[] = [];

  let sampledCount = 0;
  let boolMatches = 0;
  let numMatches = 0;
  let dateMatches = 0;

  for (let i = 0; i < rows.length; i++) {
    const value = rows[i][name] ?? null;
    if (isNullishCell(value)) {
      nullCount++;
      continue;
    }

    nonNullCount++;
    const strVal = String(value);
    if (uniqueValues.size < 10000) {
      uniqueValues.add(strVal);
    }
    if (sampleValues.length < 4 && !sampleValues.includes(strVal)) {
      sampleValues.push(strVal.length > 48 ? `${strVal.slice(0, 45)}...` : strVal);
    }

    if (sampledCount < MAX_INFERENCE_ROWS) {
      sampledCount++;
      if (parseBooleanValue(value) !== null) boolMatches++;
      if (parseNumericValue(value) !== null) numMatches++;
      if (parseDateTimestamp(value) !== null) dateMatches++;
    }
  }

  const warnings: string[] = [];
  const totalRows = rows.length;
  const nullPct = totalRows > 0 ? Math.round((nullCount / totalRows) * 1000) / 10 : 0;

  let inferredType: ColumnType = 'categorical';
  let confidence = 1;
  let mixedTypeCount = 0;

  if (nonNullCount === 0) {
    inferredType = 'categorical';
    confidence = 1;
    warnings.push(totalRows === 0 ? 'Dataset has no rows.' : 'All values in this column are empty.');
  } else {
    const boolRatio = boolMatches / sampledCount;
    const numRatio = numMatches / sampledCount;
    const dateRatio = dateMatches / sampledCount;

    if (boolRatio >= BOOLEAN_THRESHOLD) {
      inferredType = 'boolean';
      confidence = boolRatio;
    } else if (numRatio >= NUMERIC_THRESHOLD) {
      inferredType = 'numeric';
      confidence = numRatio;
    } else if (dateRatio >= DATE_THRESHOLD) {
      inferredType = 'date';
      confidence = dateRatio;
    } else {
      inferredType = 'categorical';
      confidence = 1;
    }

    if (inferredType !== 'categorical') {
      for (let i = 0; i < rows.length; i++) {
        const value = rows[i][name] ?? null;
        if (isNullishCell(value)) continue;
        const ok =
          inferredType === 'numeric'
            ? parseNumericValue(value) !== null
            : inferredType === 'boolean'
              ? parseBooleanValue(value) !== null
              : parseDateTimestamp(value) !== null;
        if (!ok) mixedTypeCount++;
      }

      if (mixedTypeCount > 0) {
        warnings.push(
          `${mixedTypeCount} non-${inferredType} value${mixedTypeCount === 1 ? '' : 's'} detected (mixed data types).`,
        );
      }
    }
  }

  if (nonNullCount > 0 && nullPct >= 25) {
    warnings.push(`${nullPct}% missing values.`);
  }

  return {
    name,
    inferredType,
    confidence: Math.round(confidence * 100) / 100,
    nullCount,
    nullPct,
    uniqueCount: uniqueValues.size,
    nonNullCount,
    mixedTypeCount,
    sampleValues,
    warnings,
  };
}

export function inferSchema(headers: string[], rows: DataRow[]): ColumnSchema[] {
  return headers.map((header) => inferColumnSchema(header, rows));
}

export function getEffectiveColumnType(
  column: ColumnSchema,
  overrides: Record<string, ColumnType>,
): ColumnType {
  return overrides[column.name] ?? column.inferredType;
}
