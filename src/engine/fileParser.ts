import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { DataFormat, DataRow, LoadedDataset } from '../types/dataset';
import { createId, estimateMemoryBytes, estimateStorageBytes } from './formatters';
import { inferSchema, normalizeCellValue, sanitizeHeaders } from './schemaInference';

export type SupportedExtension = 'csv' | 'tsv' | 'json' | 'xlsx';

export interface SheetPreview {
  name: string;
  rowCount: number;
  columnCount: number;
  isEmpty: boolean;
}

export interface ExcelWorkbookSession {
  fileName: string;
  workbook: XLSX.WorkBook;
  sheets: SheetPreview[];
}

export class DataParseError extends Error {
  readonly details?: string;

  constructor(message: string, details?: string) {
    super(message);
    this.name = 'DataParseError';
    this.details = details;
  }
}

export function getFileExtension(fileName: string): SupportedExtension | null {
  const parts = fileName.toLowerCase().split('.');
  if (parts.length < 2) return null;
  const ext = parts[parts.length - 1];
  if (ext === 'csv' || ext === 'tsv' || ext === 'json' || ext === 'xlsx') {
    return ext;
  }
  return null;
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim() || 'Untitled Dataset';
}

export function buildLoadedDataset(options: {
  name: string;
  sourceFileName: string;
  format: DataFormat;
  sheetName?: string;
  headers: string[];
  rows: DataRow[];
  warnings?: string[];
  isSample?: boolean;
}): LoadedDataset {
  const schema = inferSchema(options.headers, options.rows);
  const now = new Date().toISOString();
  const columnWarnings = schema.flatMap((col) =>
    col.warnings.map((w) => `${col.name}: ${w}`),
  );
  const combinedWarnings = [...(options.warnings ?? []), ...columnWarnings];

  return {
    metadata: {
      id: createId('ds'),
      name: options.name,
      sourceFileName: options.sourceFileName,
      format: options.format,
      sheetName: options.sheetName,
      rowCount: options.rows.length,
      columnCount: options.headers.length,
      memoryBytes: estimateMemoryBytes(options.rows, options.headers),
      storageBytes: estimateStorageBytes(options.rows),
      schema,
      columnOverrides: {},
      warnings: combinedWarnings,
      createdAt: now,
      updatedAt: now,
      isSample: options.isSample,
    },
    rows: options.rows,
  };
}

function buildRowsFromMatrix(
  matrix: unknown[][],
  extraWarnings: string[] = [],
): { headers: string[]; rows: DataRow[]; warnings: string[] } {
  const nonEmptyMatrix = matrix.filter(
    (row) => Array.isArray(row) && row.some((cell) => normalizeCellValue(cell) !== null),
  );

  if (nonEmptyMatrix.length === 0) {
    throw new DataParseError(
      'The file or sheet contains no readable data.',
      'Ensure the first row has column headers and rows contain values.',
    );
  }

  const maxCols = nonEmptyMatrix.reduce((max, row) => Math.max(max, row.length), 0);
  if (maxCols === 0) {
    throw new DataParseError('No columns were detected in the file.');
  }

  const rawHeaders = Array.from({ length: maxCols }, (_, idx) =>
    nonEmptyMatrix[0][idx] !== undefined && nonEmptyMatrix[0][idx] !== null
      ? String(nonEmptyMatrix[0][idx])
      : '',
  );
  const { headers, warnings: headerWarnings } = sanitizeHeaders(rawHeaders);

  const rows: DataRow[] = [];
  for (let r = 1; r < nonEmptyMatrix.length; r++) {
    const rawRow = nonEmptyMatrix[r];
    const rowObj: DataRow = {};
    for (let c = 0; c < headers.length; c++) {
      rowObj[headers[c]] = normalizeCellValue(rawRow[c]);
    }
    rows.push(rowObj);
  }

  const warnings = [...extraWarnings, ...headerWarnings];
  if (rows.length === 0) {
    warnings.push('Headers were imported, but the dataset contains 0 data rows.');
  }

  return { headers, rows, warnings };
}

export function parseDelimitedText(
  text: string,
  format: 'csv' | 'tsv',
  sourceFileName: string,
): LoadedDataset {
  const trimmed = text.replace(/^\uFEFF/, '');
  if (!trimmed.trim()) {
    throw new DataParseError('The file is empty.', 'Upload a file containing at least a header row.');
  }

  const result = Papa.parse<string[]>(trimmed, {
    delimiter: format === 'tsv' ? '\t' : '',
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
  });

  const warnings: string[] = [];
  if (result.errors.length > 0) {
    const fatalOnly = result.errors.filter(
      (err) => err.code === 'MissingQuotes' || err.code === 'UndetectableDelimiter',
    );
    const sampleError = result.errors[0];
    if (result.data.length === 0 && fatalOnly.length > 0) {
      throw new DataParseError(
        `Malformed ${format.toUpperCase()} syntax.`,
        `Row ${sampleError.row ?? 0}: ${sampleError.message}`,
      );
    }
    warnings.push(
      `Parser reported ${result.errors.length} formatting issue${result.errors.length === 1 ? '' : 's'} (e.g., row ${sampleError.row ?? 0}: ${sampleError.message}).`,
    );
  }

  const { headers, rows, warnings: matrixWarnings } = buildRowsFromMatrix(result.data, warnings);

  return buildLoadedDataset({
    name: stripExtension(sourceFileName),
    sourceFileName,
    format,
    headers,
    rows,
    warnings: matrixWarnings,
  });
}

function flattenObject(
  input: Record<string, unknown>,
  prefix = '',
  depth = 0,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (
      depth < 2 &&
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      !(value instanceof Date)
    ) {
      const nested = flattenObject(value as Record<string, unknown>, nextKey, depth + 1);
      if (Object.keys(nested).length === 0) {
        out[nextKey] = null;
      } else {
        Object.assign(out, nested);
      }
    } else {
      out[nextKey] = value;
    }
  }
  return out;
}

export function parseJsonText(text: string, sourceFileName: string): LoadedDataset {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    throw new DataParseError('The JSON file is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new DataParseError(
      'Invalid JSON syntax.',
      err instanceof Error ? err.message : 'Unable to parse JSON content.',
    );
  }

  const warnings: string[] = [];
  let records: unknown[] = [];

  if (Array.isArray(parsed)) {
    records = parsed;
  } else if (parsed !== null && typeof parsed === 'object') {
    const entries = Object.entries(parsed as Record<string, unknown>);
    const arrayEntry = entries.find(
      ([, v]) => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object',
    );
    if (arrayEntry) {
      records = arrayEntry[1] as unknown[];
      warnings.push(`Extracted records array from top-level key "${arrayEntry[0]}".`);
    } else {
      records = [parsed];
      warnings.push('Loaded top-level JSON object as a single-row dataset.');
    }
  } else {
    throw new DataParseError(
      'Unsupported JSON structure.',
      'Expected an array of objects or an object containing a records array.',
    );
  }

  if (records.length === 0) {
    throw new DataParseError('JSON array is empty (0 records).');
  }

  const objectRecords = records.map((item) => {
    if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
      return flattenObject(item as Record<string, unknown>);
    }
    return { value: item };
  });

  const rawHeaderSet: string[] = [];
  const seen = new Set<string>();
  for (const record of objectRecords) {
    for (const key of Object.keys(record)) {
      if (!seen.has(key)) {
        seen.add(key);
        rawHeaderSet.push(key);
      }
    }
  }

  if (rawHeaderSet.length === 0) {
    throw new DataParseError('JSON records contain no fields.');
  }

  const { headers, warnings: headerWarnings } = sanitizeHeaders(rawHeaderSet);
  const rows: DataRow[] = objectRecords.map((record) => {
    const row: DataRow = {};
    for (let i = 0; i < headers.length; i++) {
      row[headers[i]] = normalizeCellValue(record[rawHeaderSet[i]]);
    }
    return row;
  });

  return buildLoadedDataset({
    name: stripExtension(sourceFileName),
    sourceFileName,
    format: 'json',
    headers,
    rows,
    warnings: [...warnings, ...headerWarnings],
  });
}

export async function inspectExcelWorkbook(file: File): Promise<ExcelWorkbookSession> {
  if (file.size === 0) {
    throw new DataParseError('The Excel file is empty.');
  }

  let workbook: XLSX.WorkBook;
  try {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  } catch (err) {
    throw new DataParseError(
      'Unable to read Excel workbook (.xlsx).',
      err instanceof Error ? err.message : 'The file may be corrupted or password-protected.',
    );
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new DataParseError('The Excel workbook contains no sheets.');
  }

  const sheets: SheetPreview[] = workbook.SheetNames.map((name) => {
    const worksheet = workbook.Sheets[name];
    const ref = worksheet?.['!ref'];
    if (!ref) {
      return { name, rowCount: 0, columnCount: 0, isEmpty: true };
    }
    const range = XLSX.utils.decode_range(ref);
    const totalRows = Math.max(0, range.e.r - range.s.r + 1);
    const totalCols = Math.max(0, range.e.c - range.s.c + 1);
    return {
      name,
      rowCount: Math.max(0, totalRows - 1),
      columnCount: totalCols,
      isEmpty: totalRows === 0 || totalCols === 0,
    };
  });

  return {
    fileName: file.name,
    workbook,
    sheets,
  };
}

export function parseExcelSheet(
  session: ExcelWorkbookSession,
  sheetName: string,
): LoadedDataset {
  const worksheet = session.workbook.Sheets[sheetName];
  if (!worksheet) {
    throw new DataParseError(`Sheet "${sheetName}" was not found in "${session.fileName}".`);
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    defval: null,
    blankrows: false,
    raw: true,
  });

  const warnings: string[] = [];
  if (session.sheets.length > 1) {
    warnings.push(`Imported sheet "${sheetName}" from a ${session.sheets.length}-sheet workbook.`);
  }

  const { headers, rows, warnings: matrixWarnings } = buildRowsFromMatrix(matrix, warnings);
  const baseName = stripExtension(session.fileName);
  const datasetName = session.sheets.length > 1 ? `${baseName} — ${sheetName}` : baseName;

  return buildLoadedDataset({
    name: datasetName,
    sourceFileName: session.fileName,
    format: 'xlsx',
    sheetName,
    headers,
    rows,
    warnings: matrixWarnings,
  });
}

export async function parseFlatFile(file: File): Promise<LoadedDataset> {
  const ext = getFileExtension(file.name);
  if (!ext) {
    throw new DataParseError(
      'Unsupported file format.',
      'Please upload a .csv, .tsv, .json, or .xlsx file.',
    );
  }
  if (ext === 'xlsx') {
    const session = await inspectExcelWorkbook(file);
    return parseExcelSheet(session, session.sheets[0].name);
  }
  if (file.size === 0) {
    throw new DataParseError('The selected file is empty (0 bytes).');
  }

  const text = await file.text();
  if (ext === 'json') {
    return parseJsonText(text, file.name);
  }
  return parseDelimitedText(text, ext, file.name);
}
