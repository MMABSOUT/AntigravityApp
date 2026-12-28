import type {
  CellValue,
  ColumnType,
  DataRow,
  DatasetMetadata,
  LoadedDataset,
} from '../types/dataset';
import {
  estimateMemoryBytes,
  estimateStorageBytes,
  formatNumber,
  isNullishCell,
  parseBooleanValue,
  parseDateTimestamp,
  parseNumericValue,
} from './formatters';
import { getEffectiveColumnType, inferSchema } from './schemaInference';

export interface FrequencyItem {
  value: string;
  count: number;
  pct: number;
}

export interface NumericStats {
  numericCount: number;
  sum: number;
  mean: number;
  median: number;
  stdDev: number;
  min: number;
  q1: number;
  q3: number;
  iqr: number;
  max: number;
  skewness: number | null;
  outlierCount: number;
}

export interface ColumnProfile {
  name: string;
  type: ColumnType;
  inferredType: ColumnType;
  isOverridden: boolean;
  totalCount: number;
  nonNullCount: number;
  nullCount: number;
  nullPct: number;
  uniqueCount: number;
  uniquePct: number;
  mixedTypeCount: number;
  warnings: string[];
  numeric: NumericStats | null;
  topValues: FrequencyItem[];
  modeValue: CellValue;
  minDate: string | null;
  maxDate: string | null;
}

export interface CorrelationMatrix {
  columns: string[];
  values: Array<Array<number | null>>;
  pairCounts: number[][];
}

export interface DatasetProfile {
  rowCount: number;
  columnCount: number;
  totalCells: number;
  missingCells: number;
  missingCellPct: number;
  duplicateRowCount: number;
  completeRowCount: number;
  memoryBytes: number;
  columns: ColumnProfile[];
  correlationMatrix: CorrelationMatrix;
}

export interface CleaningResult {
  dataset: LoadedDataset;
  affectedCount: number;
  summary: string;
}

export type FillStrategy = 'mean' | 'median' | 'mode';

/**
 * Linear interpolation quantile (R / NumPy method 7) on a pre-sorted ascending array.
 */
export function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  if (sorted.length === 1) return sorted[0];
  const clamped = Math.max(0, Math.min(1, p));
  const index = clamped * (sorted.length - 1);
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  const weight = index - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

export function computeNumericStats(rawValues: number[]): NumericStats | null {
  const values = rawValues.filter((v) => Number.isFinite(v));
  const n = values.length;
  if (n === 0) return null;

  const sorted = [...values].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += sorted[i];
  const mean = sum / n;

  let m2 = 0;
  let m3 = 0;
  for (let i = 0; i < n; i++) {
    const diff = sorted[i] - mean;
    m2 += diff * diff;
    m3 += diff * diff * diff;
  }

  // Sample variance (Bessel's correction) when n > 1
  const variance = n > 1 ? m2 / (n - 1) : 0;
  const stdDev = Math.sqrt(variance);

  // Adjusted Fisher-Pearson standardized moment coefficient (G1)
  let skewness: number | null = null;
  if (n >= 3 && stdDev > 0) {
    const rawG1 = (m3 / n) / Math.pow(Math.sqrt(m2 / n), 3);
    const correction = Math.sqrt(n * (n - 1)) / (n - 2);
    const g1 = rawG1 * correction;
    skewness = Number.isFinite(g1) ? g1 : null;
  }

  const min = sorted[0];
  const q1 = quantile(sorted, 0.25);
  const median = quantile(sorted, 0.5);
  const q3 = quantile(sorted, 0.75);
  const max = sorted[n - 1];
  const iqr = q3 - q1;

  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;
  let outlierCount = 0;
  for (let i = 0; i < n; i++) {
    if (sorted[i] < lowerFence || sorted[i] > upperFence) {
      outlierCount++;
    }
  }

  return {
    numericCount: n,
    sum,
    mean,
    median,
    stdDev,
    min,
    q1,
    q3,
    iqr,
    max,
    skewness,
    outlierCount,
  };
}

function buildRowSignature(row: DataRow, columnNames: string[]): string {
  const parts: string[] = new Array(columnNames.length);
  for (let i = 0; i < columnNames.length; i++) {
    const val = row[columnNames[i]] ?? null;
    if (isNullishCell(val)) {
      parts[i] = '\u0000NULL';
    } else if (typeof val === 'number') {
      parts[i] = `\u0001N:${val}`;
    } else if (typeof val === 'boolean') {
      parts[i] = `\u0001B:${val ? '1' : '0'}`;
    } else {
      parts[i] = `\u0001S:${val}`;
    }
  }
  return parts.join('\u001f');
}

export function countDuplicateRows(rows: DataRow[], columnNames: string[]): number {
  if (rows.length <= 1 || columnNames.length === 0) return 0;
  const seen = new Set<string>();
  let duplicates = 0;
  for (let i = 0; i < rows.length; i++) {
    const sig = buildRowSignature(rows[i], columnNames);
    if (seen.has(sig)) {
      duplicates++;
    } else {
      seen.add(sig);
    }
  }
  return duplicates;
}

export function computePearsonPair(
  xs: number[],
  ys: number[],
): { r: number | null; n: number } {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return { r: null, n };

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }

  const denom = Math.sqrt(varX * varY);
  if (denom === 0 || !Number.isFinite(denom)) {
    return { r: null, n };
  }
  const r = cov / denom;
  return { r: Math.max(-1, Math.min(1, r)), n };
}

export function computeCorrelationMatrix(
  rows: DataRow[],
  columns: Array<{ name: string; type: ColumnType }>,
): CorrelationMatrix {
  const numericCols = columns.filter((c) => c.type === 'numeric').map((c) => c.name);
  const k = numericCols.length;
  if (k === 0) {
    return { columns: [], values: [], pairCounts: [] };
  }

  // Pre-parse each numeric column once for O(n * k^2) speed
  const parsed: Array<Array<number | null>> = numericCols.map((colName) => {
    const arr = new Array<number | null>(rows.length);
    for (let r = 0; r < rows.length; r++) {
      arr[r] = parseNumericValue(rows[r][colName] ?? null);
    }
    return arr;
  });

  const values: Array<Array<number | null>> = Array.from({ length: k }, () =>
    new Array<number | null>(k).fill(null),
  );
  const pairCounts: number[][] = Array.from({ length: k }, () =>
    new Array<number>(k).fill(0),
  );

  for (let i = 0; i < k; i++) {
    let validCount = 0;
    const xs: number[] = [];
    for (let r = 0; r < rows.length; r++) {
      const v = parsed[i][r];
      if (v !== null) {
        validCount++;
        xs.push(v);
      }
    }
    pairCounts[i][i] = validCount;
    const diag = computePearsonPair(xs, xs);
    values[i][i] = diag.r;

    for (let j = i + 1; j < k; j++) {
      const pairX: number[] = [];
      const pairY: number[] = [];
      for (let r = 0; r < rows.length; r++) {
        const vx = parsed[i][r];
        const vy = parsed[j][r];
        if (vx !== null && vy !== null) {
          pairX.push(vx);
          pairY.push(vy);
        }
      }
      const { r, n } = computePearsonPair(pairX, pairY);
      values[i][j] = r;
      values[j][i] = r;
      pairCounts[i][j] = n;
      pairCounts[j][i] = n;
    }
  }

  return { columns: numericCols, values, pairCounts };
}

function profileColumn(
  name: string,
  rows: DataRow[],
  effectiveType: ColumnType,
  inferredType: ColumnType,
  isOverridden: boolean,
  baseWarnings: string[],
  mixedTypeCount: number,
): ColumnProfile {
  const totalCount = rows.length;
  let nullCount = 0;
  let nonNullCount = 0;

  const freqMap = new Map<string, { raw: CellValue; count: number }>();
  const numericValues: number[] = [];
  let minTs: number | null = null;
  let maxTs: number | null = null;
  let minDateStr: string | null = null;
  let maxDateStr: string | null = null;

  for (let i = 0; i < rows.length; i++) {
    const val = rows[i][name] ?? null;
    if (isNullishCell(val)) {
      nullCount++;
      continue;
    }
    nonNullCount++;

    const key =
      effectiveType === 'boolean' && parseBooleanValue(val) !== null
        ? String(parseBooleanValue(val))
        : String(val);

    const existing = freqMap.get(key);
    if (existing) {
      existing.count++;
    } else {
      freqMap.set(key, { raw: val, count: 1 });
    }

    if (effectiveType === 'numeric') {
      const num = parseNumericValue(val);
      if (num !== null) numericValues.push(num);
    } else if (effectiveType === 'date') {
      const ts = parseDateTimestamp(val);
      if (ts !== null) {
        if (minTs === null || ts < minTs) {
          minTs = ts;
          minDateStr = new Date(ts).toISOString().slice(0, 10);
        }
        if (maxTs === null || ts > maxTs) {
          maxTs = ts;
          maxDateStr = new Date(ts).toISOString().slice(0, 10);
        }
      }
    }
  }

  const nullPct = totalCount > 0 ? Math.round((nullCount / totalCount) * 1000) / 10 : 0;
  const uniqueCount = freqMap.size;
  const uniquePct = nonNullCount > 0 ? Math.round((uniqueCount / nonNullCount) * 1000) / 10 : 0;

  const sortedFreq = Array.from(freqMap.entries()).sort((a, b) => b[1].count - a[1].count);
  const modeValue: CellValue = sortedFreq.length > 0 ? sortedFreq[0][1].raw : null;

  const topValues: FrequencyItem[] =
    effectiveType === 'categorical' || effectiveType === 'boolean'
      ? sortedFreq.slice(0, 5).map(([value, entry]) => ({
          value,
          count: entry.count,
          pct: nonNullCount > 0 ? Math.round((entry.count / nonNullCount) * 1000) / 10 : 0,
        }))
      : [];

  const numeric = effectiveType === 'numeric' ? computeNumericStats(numericValues) : null;

  return {
    name,
    type: effectiveType,
    inferredType,
    isOverridden,
    totalCount,
    nonNullCount,
    nullCount,
    nullPct,
    uniqueCount,
    uniquePct,
    mixedTypeCount,
    warnings: baseWarnings,
    numeric,
    topValues,
    modeValue,
    minDate: minDateStr,
    maxDate: maxDateStr,
  };
}

export function profileDataset(dataset: LoadedDataset): DatasetProfile {
  const { metadata, rows } = dataset;
  const columnSchemas = metadata.schema;
  const columnNames = columnSchemas.map((c) => c.name);
  const rowCount = rows.length;
  const columnCount = columnSchemas.length;

  let missingCells = 0;
  let completeRowCount = 0;
  for (let r = 0; r < rowCount; r++) {
    let rowHasNull = false;
    for (let c = 0; c < columnCount; c++) {
      if (isNullishCell(rows[r][columnNames[c]] ?? null)) {
        missingCells++;
        rowHasNull = true;
      }
    }
    if (!rowHasNull && columnCount > 0) {
      completeRowCount++;
    }
  }

  const totalCells = rowCount * columnCount;
  const missingCellPct = totalCells > 0 ? Math.round((missingCells / totalCells) * 1000) / 10 : 0;
  const duplicateRowCount = countDuplicateRows(rows, columnNames);

  const columns: ColumnProfile[] = columnSchemas.map((colSchema) => {
    const effectiveType = getEffectiveColumnType(colSchema, metadata.columnOverrides);
    return profileColumn(
      colSchema.name,
      rows,
      effectiveType,
      colSchema.inferredType,
      Boolean(metadata.columnOverrides[colSchema.name]),
      colSchema.warnings,
      colSchema.mixedTypeCount,
    );
  });

  const correlationMatrix = computeCorrelationMatrix(
    rows,
    columns.map((c) => ({ name: c.name, type: c.type })),
  );

  return {
    rowCount,
    columnCount,
    totalCells,
    missingCells,
    missingCellPct,
    duplicateRowCount,
    completeRowCount,
    memoryBytes: metadata.memoryBytes,
    columns,
    correlationMatrix,
  };
}

function rebuildDatasetMetadata(
  prev: DatasetMetadata,
  headers: string[],
  rows: DataRow[],
  overrides: Record<string, ColumnType>,
): DatasetMetadata {
  const schema = inferSchema(headers, rows);
  const columnWarnings = schema.flatMap((col) => col.warnings.map((w) => `${col.name}: ${w}`));
  const validOverrides: Record<string, ColumnType> = {};
  for (const h of headers) {
    if (overrides[h]) {
      validOverrides[h] = overrides[h];
    }
  }

  return {
    ...prev,
    rowCount: rows.length,
    columnCount: headers.length,
    memoryBytes: estimateMemoryBytes(rows, headers),
    storageBytes: estimateStorageBytes(rows),
    schema,
    columnOverrides: validOverrides,
    warnings: columnWarnings,
    updatedAt: new Date().toISOString(),
  };
}

export function dropDuplicateRows(dataset: LoadedDataset): CleaningResult {
  const columnNames = dataset.metadata.schema.map((c) => c.name);
  const seen = new Set<string>();
  const kept: DataRow[] = [];
  let removed = 0;

  for (let i = 0; i < dataset.rows.length; i++) {
    const row = dataset.rows[i];
    const sig = buildRowSignature(row, columnNames);
    if (seen.has(sig)) {
      removed++;
    } else {
      seen.add(sig);
      kept.push(row);
    }
  }

  if (removed === 0) {
    return { dataset, affectedCount: 0, summary: 'No duplicate rows found.' };
  }

  const nextMetadata = rebuildDatasetMetadata(
    dataset.metadata,
    columnNames,
    kept,
    dataset.metadata.columnOverrides,
  );
  return {
    dataset: { metadata: nextMetadata, rows: kept },
    affectedCount: removed,
    summary: `Removed ${removed.toLocaleString()} duplicate row${removed === 1 ? '' : 's'}.`,
  };
}

export function fillMissingValues(
  dataset: LoadedDataset,
  columnName: string,
  strategy: FillStrategy,
): CleaningResult {
  const colSchema = dataset.metadata.schema.find((c) => c.name === columnName);
  if (!colSchema) {
    throw new Error(`Column "${columnName}" was not found.`);
  }

  const effectiveType = getEffectiveColumnType(colSchema, dataset.metadata.columnOverrides);
  const colProfile = profileColumn(
    colSchema.name,
    dataset.rows,
    effectiveType,
    colSchema.inferredType,
    Boolean(dataset.metadata.columnOverrides[colSchema.name]),
    colSchema.warnings,
    colSchema.mixedTypeCount,
  );

  if (colProfile.nullCount === 0) {
    return { dataset, affectedCount: 0, summary: `"${columnName}" has no missing values.` };
  }

  let replacement: CellValue = null;
  if (strategy === 'mean') {
    if (!colProfile.numeric) {
      throw new Error(`Cannot fill "${columnName}" with mean: column has no numeric values.`);
    }
    replacement = Math.round(colProfile.numeric.mean * 10000) / 10000;
  } else if (strategy === 'median') {
    if (!colProfile.numeric) {
      throw new Error(`Cannot fill "${columnName}" with median: column has no numeric values.`);
    }
    replacement = Math.round(colProfile.numeric.median * 10000) / 10000;
  } else {
    if (isNullishCell(colProfile.modeValue)) {
      throw new Error(`Cannot fill "${columnName}" with mode: column is entirely empty.`);
    }
    replacement = colProfile.modeValue;
  }

  let filled = 0;
  const nextRows: DataRow[] = dataset.rows.map((row) => {
    const val = row[columnName] ?? null;
    if (!isNullishCell(val)) return row;
    filled++;
    return { ...row, [columnName]: replacement };
  });

  const headers = dataset.metadata.schema.map((c) => c.name);
  const nextMetadata = rebuildDatasetMetadata(
    dataset.metadata,
    headers,
    nextRows,
    dataset.metadata.columnOverrides,
  );

  const formattedVal =
    typeof replacement === 'number' ? formatNumber(replacement) : String(replacement);

  return {
    dataset: { metadata: nextMetadata, rows: nextRows },
    affectedCount: filled,
    summary: `Filled ${filled.toLocaleString()} missing cell${filled === 1 ? '' : 's'} in "${columnName}" with ${strategy} (${formattedVal}).`,
  };
}

export function dropColumn(dataset: LoadedDataset, columnName: string): CleaningResult {
  const headers = dataset.metadata.schema.map((c) => c.name);
  if (!headers.includes(columnName)) {
    throw new Error(`Column "${columnName}" was not found.`);
  }
  if (headers.length <= 1) {
    throw new Error('Cannot drop the last remaining column in a dataset.');
  }

  const nextHeaders = headers.filter((h) => h !== columnName);
  const nextRows: DataRow[] = dataset.rows.map((row) => {
    const copy: DataRow = {};
    for (let i = 0; i < nextHeaders.length; i++) {
      copy[nextHeaders[i]] = row[nextHeaders[i]] ?? null;
    }
    return copy;
  });

  const nextMetadata = rebuildDatasetMetadata(
    dataset.metadata,
    nextHeaders,
    nextRows,
    dataset.metadata.columnOverrides,
  );

  return {
    dataset: { metadata: nextMetadata, rows: nextRows },
    affectedCount: 1,
    summary: `Dropped column "${columnName}".`,
  };
}
