import { useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Database,
  FileSpreadsheet,
  FileText,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { LoadedDataset } from '../types/dataset';
import {
  DataParseError,
  getFileExtension,
  inspectExcelWorkbook,
  parseExcelSheet,
  parseFlatFile,
  type ExcelWorkbookSession,
} from '../engine/fileParser';
import { SAMPLE_DATASETS, type SampleDatasetSpec } from '../data/sampleDatasets';

interface DataUploaderProps {
  onImport: (dataset: LoadedDataset) => Promise<void>;
  onCancel?: () => void;
  compact?: boolean;
}

export function DataUploader({ onImport, onCancel, compact = false }: DataUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [loadingSampleKey, setLoadingSampleKey] = useState<string | null>(null);
  const [error, setError] = useState<{ title: string; details?: string } | null>(null);
  const [excelSession, setExcelSession] = useState<ExcelWorkbookSession | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');

  const handleFile = async (file: File) => {
    setError(null);
    setExcelSession(null);
    setSelectedSheet('');

    const ext = getFileExtension(file.name);
    if (!ext) {
      setError({
        title: `Unsupported file type: "${file.name}"`,
        details: 'Please select a .csv, .tsv, .json, or .xlsx file.',
      });
      return;
    }

    setIsProcessing(true);
    try {
      if (ext === 'xlsx') {
        const session = await inspectExcelWorkbook(file);
        if (session.sheets.length === 1) {
          if (session.sheets[0].isEmpty) {
            throw new DataParseError(
              `Sheet "${session.sheets[0].name}" appears to be empty.`,
              'Add column headers and rows to your Excel sheet before importing.',
            );
          }
          const dataset = parseExcelSheet(session, session.sheets[0].name);
          await onImport(dataset);
        } else {
          setExcelSession(session);
          const firstNonEmpty = session.sheets.find((s) => !s.isEmpty) ?? session.sheets[0];
          setSelectedSheet(firstNonEmpty.name);
        }
      } else {
        const dataset = await parseFlatFile(file);
        await onImport(dataset);
      }
    } catch (err) {
      if (err instanceof DataParseError) {
        setError({ title: err.message, details: err.details });
      } else {
        setError({
          title: 'Failed to import file',
          details: err instanceof Error ? err.message : 'An unknown error occurred.',
        });
      }
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleImportExcelSheet = async () => {
    if (!excelSession || !selectedSheet) return;
    setError(null);
    setIsProcessing(true);
    try {
      const dataset = parseExcelSheet(excelSession, selectedSheet);
      setExcelSession(null);
      setSelectedSheet('');
      await onImport(dataset);
    } catch (err) {
      if (err instanceof DataParseError) {
        setError({ title: err.message, details: err.details });
      } else {
        setError({
          title: `Failed to parse sheet "${selectedSheet}"`,
          details: err instanceof Error ? err.message : 'An unknown error occurred.',
        });
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSampleLoad = async (spec: SampleDatasetSpec) => {
    setError(null);
    setExcelSession(null);
    setLoadingSampleKey(spec.key);
    try {
      const dataset = spec.build();
      await onImport(dataset);
    } catch (err) {
      setError({
        title: `Failed to load sample dataset "${spec.title}"`,
        details: err instanceof Error ? err.message : 'An unknown error occurred.',
      });
    } finally {
      setLoadingSampleKey(null);
    }
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  return (
    <div className={compact ? 'w-full' : 'mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:py-12'}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            {compact ? 'Import Dataset' : 'Explore data directly in your browser'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Drop a CSV, TSV, JSON, or Excel workbook to infer schemas and save locally in
            IndexedDB. Nothing leaves your device.
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close import panel"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">{error.title}</p>
            {error.details && (
              <p className="mt-0.5 text-xs text-rose-700">{error.details}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Excel Multi-Sheet Selector */}
      {excelSession ? (
        <div className="mb-8 rounded-xl border border-teal-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Select an Excel sheet</h2>
                <p className="font-mono text-xs text-slate-500">
                  {excelSession.fileName} · {excelSession.sheets.length} sheets detected
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setExcelSession(null);
                setSelectedSheet('');
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Choose another file
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {excelSession.sheets.map((sheet) => {
              const isSelected = selectedSheet === sheet.name;
              return (
                <button
                  key={sheet.name}
                  type="button"
                  disabled={sheet.isEmpty}
                  onClick={() => setSelectedSheet(sheet.name)}
                  className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition ${
                    sheet.isEmpty
                      ? 'border-slate-200 bg-slate-50 text-slate-400'
                      : isSelected
                        ? 'border-teal-500 bg-teal-50/70 text-teal-950 ring-1 ring-teal-500/30'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-teal-300 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate text-sm font-medium">{sheet.name}</span>
                  <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                    {sheet.isEmpty
                      ? 'Empty'
                      : `${sheet.rowCount.toLocaleString()} × ${sheet.columnCount}`}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={isProcessing || !selectedSheet}
              onClick={() => void handleImportExcelSheet()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800 disabled:opacity-60"
            >
              {isProcessing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              Import "{selectedSheet}"
            </button>
          </div>
        </div>
      ) : (
        /* Drag-and-Drop Zone */
        <div
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className={`mb-8 rounded-xl border-2 border-dashed p-8 text-center transition sm:p-10 ${
            isDragging
              ? 'border-teal-500 bg-teal-50/60'
              : 'border-slate-300 bg-white hover:border-teal-400/80 hover:bg-slate-50/40'
          }`}
        >
          <input
            ref={fileInputRef}
            id="dataset-file-input"
            type="file"
            accept=".csv,.tsv,.json,.xlsx"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />

          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-teal-700">
            {isProcessing ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : (
              <Upload className="h-6 w-6" />
            )}
          </div>

          <p className="text-sm font-semibold text-slate-900">
            {isProcessing
              ? 'Parsing file and inferring schema...'
              : isDragging
                ? 'Release to import your dataset'
                : 'Drag and drop a dataset file here'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Supports <span className="font-mono font-medium text-slate-700">.csv</span>,{' '}
            <span className="font-mono font-medium text-slate-700">.tsv</span>,{' '}
            <span className="font-mono font-medium text-slate-700">.json</span>, and multi-sheet{' '}
            <span className="font-mono font-medium text-slate-700">.xlsx</span> workbooks
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              id="choose-file-btn"
              disabled={isProcessing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-teal-800 disabled:opacity-60"
            >
              <FileText className="h-4 w-4" />
              Browse files
            </button>
          </div>
        </div>
      )}

      {/* Sample Datasets */}
      <div>
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-teal-700" />
          <h2 className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
            Instant Sample Datasets
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {SAMPLE_DATASETS.map((spec) => {
            const isLoading = loadingSampleKey === spec.key;
            return (
              <button
                key={spec.key}
                type="button"
                id={`sample-dataset-${spec.key}`}
                disabled={isProcessing || loadingSampleKey !== null}
                onClick={() => void handleSampleLoad(spec)}
                className="group flex flex-col rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-teal-300 hover:bg-teal-50/30 hover:shadow-xs disabled:opacity-60"
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 transition group-hover:bg-teal-100 group-hover:text-teal-800">
                      <Database className="h-4 w-4" />
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900">{spec.title}</h3>
                  </div>
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
                  ) : (
                    <ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-teal-700" />
                  )}
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-slate-600">{spec.subtitle}</p>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700 tabular-nums">
                    {spec.rowCount} rows × {spec.columnCount} cols
                  </span>
                  {spec.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-500"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
