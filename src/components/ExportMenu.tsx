import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Globe,
  Loader2,
} from 'lucide-react';
import type {
  DataRow,
  InsightAnnotation,
  LoadedDataset,
  WorkspaceNote,
} from '../types/dataset';
import {
  buildAnalysisReportContext,
  exportDatasetCsv,
  exportDatasetJson,
  exportDatasetXlsx,
  exportHtmlReport,
  exportMarkdownReport,
  exportPdfReport,
} from '../engine/exporter';

interface ExportMenuProps {
  dataset: LoadedDataset;
  filteredRows?: DataRow[];
  isFiltered?: boolean;
  annotations: InsightAnnotation[];
  notes: WorkspaceNote[];
  onNotify: (kind: 'success' | 'error', message: string) => void;
}

export function ExportMenu({
  dataset,
  filteredRows,
  isFiltered = false,
  annotations,
  notes,
  onNotify,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [useFiltered, setUseFiltered] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const exportRows = isFiltered && useFiltered && filteredRows ? filteredRows : dataset.rows;
  const columns = dataset.metadata.schema.map((col) => col.name);
  const baseName =
    isFiltered && useFiltered ? `${dataset.metadata.name}-filtered` : dataset.metadata.name;

  const runExport = async (key: string, action: () => string | Promise<string>) => {
    setBusyAction(key);
    try {
      const filename = await action();
      setOpen(false);
      onNotify('success', `Exported ${filename}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const makeReportContext = () =>
    buildAnalysisReportContext(
      isFiltered && useFiltered && filteredRows
        ? {
            ...dataset,
            metadata: { ...dataset.metadata, rowCount: filteredRows.length },
            rows: filteredRows,
          }
        : dataset,
      annotations,
      notes,
    );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        id="header-export-btn"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-900"
      >
        <Download className="h-3.5 w-3.5 text-teal-700" />
        <span className="hidden sm:inline">Export</span>
        <ChevronDown className="h-3 w-3 text-slate-400" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
        >
          {/* Optional filtered-vs-full toggle */}
          {isFiltered && filteredRows && (
            <label className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/60 px-2.5 py-2 text-[11px] text-teal-950">
              <span>
                Export filtered view ({filteredRows.length.toLocaleString()} /{' '}
                {dataset.rows.length.toLocaleString()} rows)
              </span>
              <input
                type="checkbox"
                checked={useFiltered}
                onChange={(e) => setUseFiltered(e.target.checked)}
                className="rounded border-teal-300 accent-teal-700"
              />
            </label>
          )}

          {/* Cleaned Dataset Export */}
          <div className="px-2 py-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Cleaned Dataset ({exportRows.length.toLocaleString()} rows)
          </div>
          <div className="space-y-0.5">
            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() =>
                void runExport('csv', () => exportDatasetCsv(exportRows, columns, baseName))
              }
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
            >
              {busyAction === 'csv' ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              ) : (
                <FileText className="h-4 w-4 text-emerald-600" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium">CSV (.csv)</div>
                <div className="text-[10px] text-slate-400">UTF-8 comma-separated values</div>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() =>
                void runExport('xlsx', () =>
                  exportDatasetXlsx(exportRows, columns, baseName, dataset.metadata.name),
                )
              }
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
            >
              {busyAction === 'xlsx' ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              ) : (
                <FileSpreadsheet className="h-4 w-4 text-teal-700" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium">Excel Workbook (.xlsx)</div>
                <div className="text-[10px] text-slate-400">Single formatted SheetJS workbook</div>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() =>
                void runExport('json', () => exportDatasetJson(exportRows, columns, baseName))
              }
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
            >
              {busyAction === 'json' ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              ) : (
                <FileJson className="h-4 w-4 text-amber-600" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium">JSON (.json)</div>
                <div className="text-[10px] text-slate-400">Pretty-printed array of objects</div>
              </div>
            </button>
          </div>

          <div className="my-2 border-t border-slate-100" />

          {/* Full Analysis Report Export */}
          <div className="px-2 py-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Full Analysis Report
          </div>
          <div className="space-y-0.5">
            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() =>
                void runExport('md', () => exportMarkdownReport(makeReportContext()))
              }
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
            >
              {busyAction === 'md' ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              ) : (
                <FileCode2 className="h-4 w-4 text-slate-600" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium">Markdown (.md)</div>
                <div className="text-[10px] text-slate-400">GitHub README &amp; issue ready</div>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() =>
                void runExport('html', () => exportHtmlReport(makeReportContext()))
              }
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
            >
              {busyAction === 'html' ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              ) : (
                <Globe className="h-4 w-4 text-sky-600" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium">Standalone HTML (.html)</div>
                <div className="text-[10px] text-slate-400">Styled offline &amp; print-ready</div>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busyAction !== null}
              onClick={() =>
                void runExport('pdf', () => exportPdfReport(makeReportContext()))
              }
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
            >
              {busyAction === 'pdf' ? (
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              ) : (
                <FileText className="h-4 w-4 text-rose-600" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium">PDF Report (.pdf)</div>
                <div className="text-[10px] text-slate-400">Multi-page jsPDF + AutoTable</div>
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
