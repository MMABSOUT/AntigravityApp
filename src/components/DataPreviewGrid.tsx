import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Cpu,
  HardDrive,
  RotateCcw,
  Rows3,
  Columns3,
  Search,
  X,
} from 'lucide-react';
import type {
  ColumnType,
  LoadedDataset,
  SavedFilterView,
  SortDirection,
} from '../types/dataset';
import {
  compareValues,
  formatBytes,
  formatCellValue,
  isNullishCell,
  isValueConformingToType,
  parseBooleanValue,
} from '../engine/formatters';
import { getEffectiveColumnType } from '../engine/schemaInference';
import { ALL_COLUMN_TYPES, COLUMN_TYPE_META, ColumnTypeBadge, ColumnTypeIcon } from './ColumnTypeBadge';

interface DataPreviewGridProps {
  dataset: LoadedDataset;
  savedViews: SavedFilterView[];
  searchQuery: string;
  sortColumn: string | null;
  sortDirection: SortDirection | null;
  onSearchChange: (query: string) => void;
  onSortChange: (column: string | null, direction: SortDirection | null) => void;
  onOverrideColumnType: (columnName: string, type: ColumnType | null) => Promise<void>;
  onSaveView: (name: string) => Promise<void>;
  onApplyView: (view: SavedFilterView) => void;
  onOpenSchemaTab: () => void;
}

const PAGE_SIZE_OPTIONS = [25, 50, 100, 250];

export function DataPreviewGrid({
  dataset,
  savedViews,
  searchQuery,
  sortColumn,
  sortDirection,
  onSearchChange,
  onSortChange,
  onOverrideColumnType,
  onSaveView,
  onApplyView,
  onOpenSchemaTab,
}: DataPreviewGridProps) {
  const { metadata, rows } = dataset;
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [openTypeMenuCol, setOpenTypeMenuCol] = useState<string | null>(null);
  const [showSaveView, setShowSaveView] = useState(false);
  const [viewName, setViewName] = useState('');
  const [savingView, setSavingView] = useState(false);
  const [showViewsDropdown, setShowViewsDropdown] = useState(false);
  const [showWarningsBanner, setShowWarningsBanner] = useState(true);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  // Debounce global search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (localSearch !== searchQuery) {
        onSearchChange(localSearch);
        setPage(1);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [localSearch, searchQuery, onSearchChange]);

  // Reset pagination when dataset changes
  useEffect(() => {
    setPage(1);
    setShowWarningsBanner(true);
    setOpenTypeMenuCol(null);
    setShowViewsDropdown(false);
    setShowSaveView(false);
  }, [metadata.id]);

  // Close popovers on outside click
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!menuContainerRef.current?.contains(event.target as Node)) {
        setOpenTypeMenuCol(null);
        setShowViewsDropdown(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  const columns = metadata.schema;

  const effectiveTypes = useMemo(() => {
    const map: Record<string, ColumnType> = {};
    for (const col of columns) {
      map[col.name] = getEffectiveColumnType(col, metadata.columnOverrides);
    }
    return map;
  }, [columns, metadata.columnOverrides]);

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let working = rows.map((row, originalIndex) => ({ row, originalIndex }));

    if (q) {
      working = working.filter(({ row }) => {
        for (let i = 0; i < columns.length; i++) {
          const val = row[columns[i].name];
          if (val !== null && val !== undefined && String(val).toLowerCase().includes(q)) {
            return true;
          }
        }
        return false;
      });
    }

    if (sortColumn && sortDirection) {
      const colType = effectiveTypes[sortColumn] ?? 'categorical';
      working = [...working].sort((a, b) =>
        compareValues(a.row[sortColumn] ?? null, b.row[sortColumn] ?? null, colType, sortDirection),
      );
    }

    return working;
  }, [rows, columns, searchQuery, sortColumn, sortDirection, effectiveTypes]);

  const totalMatches = filteredAndSortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalMatches / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const pageSlice = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredAndSortedRows.slice(start, start + pageSize);
  }, [filteredAndSortedRows, safePage, pageSize]);

  const startRowNum = totalMatches === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endRowNum = Math.min(totalMatches, safePage * pageSize);

  const cycleSort = (columnName: string) => {
    if (sortColumn !== columnName) {
      onSortChange(columnName, 'asc');
    } else if (sortDirection === 'asc') {
      onSortChange(columnName, 'desc');
    } else {
      onSortChange(null, null);
    }
    setPage(1);
  };

  const handleSaveViewSubmit = async () => {
    const trimmed = viewName.trim();
    if (!trimmed) return;
    setSavingView(true);
    try {
      await onSaveView(trimmed);
      setViewName('');
      setShowSaveView(false);
    } finally {
      setSavingView(false);
    }
  };

  const hasActiveFilter = Boolean(searchQuery.trim() || (sortColumn && sortDirection));

  return (
    <div ref={menuContainerRef} className="flex h-full min-h-0 flex-col gap-3 p-4 sm:p-5">
      {/* Dataset Metrics Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-lg font-semibold tracking-tight text-slate-900">
              {metadata.name}
            </h1>
            <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-slate-600 uppercase">
              {metadata.format}
            </span>
            {metadata.sheetName && (
              <span className="rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-teal-800">
                Sheet: {metadata.sheetName}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
            {metadata.sourceFileName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
            <Rows3 className="h-3.5 w-3.5 text-teal-700" />
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              {searchQuery.trim()
                ? `${totalMatches.toLocaleString()} / ${metadata.rowCount.toLocaleString()}`
                : metadata.rowCount.toLocaleString()}
            </span>
            <span className="text-slate-500">rows</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
            <Columns3 className="h-3.5 w-3.5 text-teal-700" />
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              {metadata.columnCount}
            </span>
            <span className="text-slate-500">cols</span>
          </div>
          <div
            title="Estimated in-memory JavaScript footprint"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          >
            <Cpu className="h-3.5 w-3.5 text-slate-400" />
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              {formatBytes(metadata.memoryBytes)}
            </span>
            <span className="text-slate-500">mem</span>
          </div>
          <div
            title="Serialized storage size in IndexedDB"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
          >
            <HardDrive className="h-3.5 w-3.5 text-slate-400" />
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              {formatBytes(metadata.storageBytes)}
            </span>
            <span className="text-slate-500">disk</span>
          </div>
        </div>
      </div>

      {/* Ingestion / Data Quality Warnings Banner */}
      {metadata.warnings.length > 0 && showWarningsBanner && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            <span className="font-medium">
              {metadata.warnings.length} data quality note
              {metadata.warnings.length === 1 ? '' : 's'}:{' '}
            </span>
            <span className="text-amber-800">{metadata.warnings.slice(0, 2).join(' · ')}</span>
            {metadata.warnings.length > 2 && (
              <button
                type="button"
                onClick={onOpenSchemaTab}
                className="ml-1.5 font-medium text-amber-950 underline underline-offset-2 hover:text-teal-800"
              >
                Inspect all in Schema tab
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowWarningsBanner(false)}
            aria-label="Dismiss warnings"
            className="rounded p-0.5 text-amber-600 hover:bg-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search, Sort & Saved Views Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              id="grid-search-input"
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search all columns..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-8 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-100 focus:outline-none"
            />
            {localSearch && (
              <button
                type="button"
                onClick={() => {
                  setLocalSearch('');
                  onSearchChange('');
                  setPage(1);
                }}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setLocalSearch('');
                onSearchChange('');
                onSortChange(null, null);
                setPage(1);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Saved Views Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowViewsDropdown((prev) => !prev);
                setShowSaveView(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Bookmark className="h-3.5 w-3.5 text-slate-500" />
              Views
              <span className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-600 tabular-nums">
                {savedViews.length}
              </span>
            </button>
            {showViewsDropdown && (
              <div className="absolute right-0 z-30 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                {savedViews.length === 0 ? (
                  <p className="px-2.5 py-3 text-center text-xs text-slate-400">
                    No saved views for this dataset yet.
                  </p>
                ) : (
                  <ul className="max-h-56 space-y-0.5 overflow-y-auto">
                    {savedViews.map((view) => (
                      <li key={view.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onApplyView(view);
                            setShowViewsDropdown(false);
                            setPage(1);
                          }}
                          className="flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition hover:bg-teal-50"
                        >
                          <span className="truncate text-xs font-medium text-slate-800">
                            {view.name}
                          </span>
                          <span className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                            {view.searchQuery ? `"${view.searchQuery}"` : 'No search'}
                            {view.sortColumn ? ` · ${view.sortColumn} (${view.sortDirection})` : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Save Current View Button */}
          {showSaveView ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={viewName}
                onChange={(e) => setViewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveViewSubmit();
                  if (e.key === 'Escape') setShowSaveView(false);
                }}
                placeholder="View name..."
                className="w-36 rounded-lg border border-teal-400 bg-white px-2.5 py-1 text-xs text-slate-900 focus:ring-2 focus:ring-teal-100 focus:outline-none"
              />
              <button
                type="button"
                disabled={!viewName.trim() || savingView}
                onClick={() => void handleSaveViewSubmit()}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                Save
              </button>
              <button
                type="button"
                onClick={() => setShowSaveView(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              id="save-view-btn"
              onClick={() => {
                setShowSaveView(true);
                setShowViewsDropdown(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-medium text-teal-800 transition hover:bg-teal-100"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Save View
            </button>
          )}

          {/* Page Size */}
          <label className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className="hidden sm:inline">Rows</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-700 focus:border-teal-400 focus:outline-none"
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Data Table Container */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-20 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th
                  scope="col"
                  className="sticky left-0 z-30 w-12 border-r border-slate-200 bg-slate-50 px-2.5 py-2.5 text-right font-mono text-[10px] font-semibold text-slate-400"
                >
                  #
                </th>
                {columns.map((col) => {
                  const effectiveType = effectiveTypes[col.name];
                  const isOverridden = Boolean(metadata.columnOverrides[col.name]);
                  const isSorted = sortColumn === col.name && sortDirection !== null;
                  const isMenuOpen = openTypeMenuCol === col.name;

                  return (
                    <th
                      key={col.name}
                      scope="col"
                      className="relative min-w-[140px] border-r border-slate-200/80 px-3 py-2 align-top font-normal last:border-r-0"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => cycleSort(col.name)}
                          className="group flex min-w-0 flex-1 items-center gap-1 text-left focus:outline-none"
                          title={`Sort by ${col.name} (${effectiveType})`}
                        >
                          <span className="truncate text-xs font-semibold text-slate-800 group-hover:text-teal-800">
                            {col.name}
                          </span>
                          <span className="shrink-0 text-slate-400 group-hover:text-teal-700">
                            {isSorted && sortDirection === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5 text-teal-700" />
                            ) : isSorted && sortDirection === 'desc' ? (
                              <ArrowDown className="h-3.5 w-3.5 text-teal-700" />
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-50 group-hover:opacity-100" />
                            )}
                          </span>
                        </button>
                      </div>

                      <div className="mt-1.5 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenTypeMenuCol(isMenuOpen ? null : col.name);
                          }}
                          title="Click to override column type"
                          className="rounded transition hover:opacity-85 focus:outline-none"
                        >
                          <ColumnTypeBadge
                            type={effectiveType}
                            overridden={isOverridden}
                            compact
                          />
                        </button>
                        {col.warnings.length > 0 && (
                          <span
                            title={col.warnings.join(' | ')}
                            className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-100 text-amber-700"
                          >
                            <AlertTriangle className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </div>

                      {/* Column Type Override Popover */}
                      {isMenuOpen && (
                        <div className="absolute top-full left-2 z-40 mt-1 w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
                          <div className="px-2 py-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                            Column type
                          </div>
                          {ALL_COLUMN_TYPES.map((typeOption) => {
                            const active = effectiveType === typeOption;
                            return (
                              <button
                                key={typeOption}
                                type="button"
                                onClick={() => {
                                  const next =
                                    typeOption === col.inferredType ? null : typeOption;
                                  void onOverrideColumnType(col.name, next);
                                  setOpenTypeMenuCol(null);
                                }}
                                className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition ${
                                  active
                                    ? 'bg-teal-50 font-medium text-teal-900'
                                    : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2">
                                  <ColumnTypeIcon type={typeOption} className="h-3.5 w-3.5" />
                                  {COLUMN_TYPE_META[typeOption].label}
                                </span>
                                {active && <Check className="h-3.5 w-3.5 text-teal-700" />}
                              </button>
                            );
                          })}
                          {isOverridden && (
                            <button
                              type="button"
                              onClick={() => {
                                void onOverrideColumnType(col.name, null);
                                setOpenTypeMenuCol(null);
                              }}
                              className="mt-1 flex w-full items-center gap-1.5 border-t border-slate-100 px-2 py-1.5 text-[11px] text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reset ({COLUMN_TYPE_META[col.inferredType].shortLabel})
                            </button>
                          )}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageSlice.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length + 1}
                    className="px-6 py-14 text-center text-sm text-slate-500"
                  >
                    {rows.length === 0 ? (
                      <div>
                        <p className="font-medium text-slate-700">This dataset has 0 rows.</p>
                        <p className="mt-1 text-xs text-slate-400">
                          Column headers were preserved so you can inspect the schema.
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="font-medium text-slate-700">
                          No rows match &ldquo;{searchQuery}&rdquo;
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setLocalSearch('');
                            onSearchChange('');
                          }}
                          className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50"
                        >
                          Clear search filter
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                pageSlice.map(({ row, originalIndex }) => (
                  <tr
                    key={originalIndex}
                    className="group transition-colors hover:bg-teal-50/35"
                  >
                    <td className="sticky left-0 z-10 border-r border-slate-100 bg-slate-50/70 px-2.5 py-2 text-right font-mono text-[10px] text-slate-400 tabular-nums group-hover:bg-teal-50/60">
                      {originalIndex + 1}
                    </td>
                    {columns.map((col) => {
                      const rawValue = row[col.name] ?? null;
                      const colType = effectiveTypes[col.name];
                      const isNull = isNullishCell(rawValue);
                      const isMismatch =
                        !isNull &&
                        colType !== 'categorical' &&
                        !isValueConformingToType(rawValue, colType);

                      return (
                        <td
                          key={col.name}
                          className={`max-w-[280px] border-r border-slate-100/80 px-3 py-2 last:border-r-0 ${
                            colType === 'numeric' ? 'text-right' : 'text-left'
                          }`}
                        >
                          {isNull ? (
                            <span className="font-mono text-[10px] text-slate-300 italic">
                              null
                            </span>
                          ) : colType === 'boolean' && parseBooleanValue(rawValue) !== null ? (
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                parseBooleanValue(rawValue)
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {formatCellValue(rawValue, 'boolean')}
                            </span>
                          ) : (
                            <span
                              title={
                                isMismatch
                                  ? `Value "${String(rawValue)}" does not match column type ${colType}`
                                  : String(rawValue)
                              }
                              className={`inline-flex max-w-full items-center gap-1.5 truncate ${
                                colType === 'numeric' || colType === 'date'
                                  ? 'font-mono text-[11px] tabular-nums'
                                  : 'text-xs'
                              } ${isMismatch ? 'text-amber-700' : 'text-slate-800'}`}
                            >
                              {isMismatch && (
                                <span
                                  aria-label="Mixed type value"
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                                />
                              )}
                              <span className="truncate">{formatCellValue(rawValue, colType)}</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-600">
          <div className="font-mono text-[11px] tabular-nums">
            Showing <span className="font-semibold text-slate-800">{startRowNum.toLocaleString()}</span>
            –<span className="font-semibold text-slate-800">{endRowNum.toLocaleString()}</span> of{' '}
            <span className="font-semibold text-slate-800">{totalMatches.toLocaleString()}</span>
            {searchQuery.trim() && (
              <span className="text-slate-400"> (filtered from {metadata.rowCount.toLocaleString()})</span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage(1)}
              aria-label="First page"
              className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronsLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 font-mono text-[11px] text-slate-700 tabular-nums">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage(totalPages)}
              aria-label="Last page"
              className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 transition hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronsRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
