import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Database,
  FileSpreadsheet,
  HardDrive,
  Info,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { DataFormat, DatasetMetadata, StorageSummary } from '../types/dataset';
import { formatBytes, formatRelativeTime } from '../engine/formatters';
import { getDatasetCounts } from '../storage/workspaceStore';

interface SavedDatasetsSidebarProps {
  datasets: DatasetMetadata[];
  activeDatasetId: string | null;
  storageSummary: StorageSummary;
  onSelect: (id: string) => void;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNewDataset: () => void;
  onCloseMobile?: () => void;
}

const FORMAT_LABELS: Record<DataFormat, { label: string; className: string }> = {
  csv: { label: 'CSV', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  tsv: { label: 'TSV', className: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  json: { label: 'JSON', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  xlsx: { label: 'XLSX', className: 'bg-teal-50 text-teal-700 border-teal-200' },
  sample: { label: 'SAMPLE', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export function SavedDatasetsSidebar({
  datasets,
  activeDatasetId,
  storageSummary,
  onSelect,
  onRename,
  onDelete,
  onNewDataset,
  onCloseMobile,
}: SavedDatasetsSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [inspectedCounts, setInspectedCounts] = useState<{ viewCount: number; noteCount: number } | null>(
    null,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => {
    if (!inspectedId) {
      setInspectedCounts(null);
      return;
    }
    let cancelled = false;
    void getDatasetCounts(inspectedId).then((counts) => {
      if (!cancelled) setInspectedCounts(counts);
    });
    return () => {
      cancelled = true;
    };
  }, [inspectedId, datasets]);

  const startRename = (ds: DatasetMetadata) => {
    setConfirmDeleteId(null);
    setRenameError(null);
    setEditingId(ds.id);
    setDraftName(ds.name);
  };

  const cancelRename = () => {
    setEditingId(null);
    setDraftName('');
    setRenameError(null);
  };

  const commitRename = async (id: string) => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setRenameError('Name cannot be empty');
      return;
    }
    setBusyId(id);
    try {
      await onRename(id, trimmed);
      setEditingId(null);
      setRenameError(null);
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Rename failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setBusyId(id);
    try {
      await onDelete(id);
      setConfirmDeleteId(null);
      if (inspectedId === id) setInspectedId(null);
    } finally {
      setBusyId(null);
    }
  };

  const quotaRatio =
    storageSummary.quotaBytes && storageSummary.quotaBytes > 0
      ? Math.min(100, (storageSummary.usedBytes / storageSummary.quotaBytes) * 100)
      : null;

  return (
    <aside
      aria-label="Saved Datasets"
      className="flex h-full w-72 shrink-0 flex-col border-r border-slate-200 bg-white"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-teal-700" />
          <h2 className="text-xs font-semibold tracking-wider text-slate-700 uppercase">
            Saved Datasets
          </h2>
          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 tabular-nums">
            {datasets.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            id="sidebar-new-dataset-btn"
            onClick={() => {
              onNewDataset();
              onCloseMobile?.();
            }}
            title="Import or add dataset"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close sidebar"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Dataset List */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {datasets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center">
            <FileSpreadsheet className="mb-2 h-7 w-7 text-slate-300" />
            <p className="text-xs font-medium text-slate-600">No saved datasets yet</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Upload a CSV, TSV, JSON, or Excel file or try a sample dataset.
            </p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {datasets.map((ds) => {
              const isActive = ds.id === activeDatasetId;
              const isEditing = editingId === ds.id;
              const isConfirmingDelete = confirmDeleteId === ds.id;
              const isInspected = inspectedId === ds.id;
              const fmt = FORMAT_LABELS[ds.format];
              const overrideCount = Object.keys(ds.columnOverrides).length;

              return (
                <li
                  key={ds.id}
                  className={`rounded-lg border transition ${
                    isActive
                      ? 'border-teal-300 bg-teal-50/60'
                      : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                  }`}
                >
                  {isEditing ? (
                    <div className="p-2.5">
                      <label htmlFor={`rename-${ds.id}`} className="sr-only">
                        Rename dataset
                      </label>
                      <input
                        ref={inputRef}
                        id={`rename-${ds.id}`}
                        type="text"
                        value={draftName}
                        onChange={(e) => {
                          setDraftName(e.target.value);
                          if (renameError) setRenameError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitRename(ds.id);
                          if (e.key === 'Escape') cancelRename();
                        }}
                        disabled={busyId === ds.id}
                        className="w-full rounded-md border border-teal-400 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:ring-2 focus:ring-teal-200 focus:outline-none"
                      />
                      {renameError && (
                        <p className="mt-1 text-[11px] text-rose-600">{renameError}</p>
                      )}
                      <div className="mt-2 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={cancelRename}
                          className="rounded px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyId === ds.id}
                          onClick={() => void commitRename(ds.id)}
                          className="inline-flex items-center gap-1 rounded bg-teal-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                        >
                          <Check className="h-3 w-3" />
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelect(ds.id);
                          onCloseMobile?.();
                        }}
                        className="w-full text-left focus:outline-none"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`line-clamp-2 text-[13px] leading-snug font-medium ${
                              isActive ? 'text-teal-950' : 'text-slate-800'
                            }`}
                          >
                            {ds.name}
                          </span>
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider ${fmt.className}`}
                          >
                            {fmt.label}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 font-mono text-[10px] text-slate-500 tabular-nums">
                          <span>{ds.rowCount.toLocaleString()} rows</span>
                          <span className="text-slate-300">·</span>
                          <span>{ds.columnCount} cols</span>
                          <span className="text-slate-300">·</span>
                          <span>{formatBytes(ds.storageBytes)}</span>
                        </div>
                      </button>

                      {/* Action Bar */}
                      <div className="mt-2 flex items-center justify-between border-t border-slate-200/60 pt-1.5">
                        <span className="text-[10px] text-slate-400">
                          {formatRelativeTime(ds.updatedAt)}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => setInspectedId(isInspected ? null : ds.id)}
                            title="Inspect storage details"
                            aria-label={`Inspect storage for ${ds.name}`}
                            className={`rounded p-1 transition ${
                              isInspected
                                ? 'bg-teal-100 text-teal-800'
                                : 'text-slate-400 hover:bg-slate-200/60 hover:text-slate-700'
                            }`}
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(ds)}
                            title="Rename dataset"
                            aria-label={`Rename ${ds.name}`}
                            className="rounded p-1 text-slate-400 transition hover:bg-slate-200/60 hover:text-slate-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteId(isConfirmingDelete ? null : ds.id)
                            }
                            title="Delete dataset"
                            aria-label={`Delete ${ds.name}`}
                            className={`rounded p-1 transition ${
                              isConfirmingDelete
                                ? 'bg-rose-100 text-rose-700'
                                : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
                            }`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Inline Storage Details Inspector */}
                      {isInspected && (
                        <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-600">
                          <dl className="space-y-1">
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-400">Source</dt>
                              <dd className="truncate font-mono text-[10px] text-slate-700">
                                {ds.sourceFileName}
                              </dd>
                            </div>
                            {ds.sheetName && (
                              <div className="flex justify-between gap-2">
                                <dt className="text-slate-400">Sheet</dt>
                                <dd className="truncate font-mono text-[10px] text-slate-700">
                                  {ds.sheetName}
                                </dd>
                              </div>
                            )}
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-400">IndexedDB</dt>
                              <dd className="font-mono text-[10px] text-slate-800 tabular-nums">
                                {formatBytes(ds.storageBytes)}
                              </dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-400">Memory est.</dt>
                              <dd className="font-mono text-[10px] text-slate-800 tabular-nums">
                                {formatBytes(ds.memoryBytes)}
                              </dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-400">Type overrides</dt>
                              <dd className="font-mono text-[10px] text-slate-800 tabular-nums">
                                {overrideCount}
                              </dd>
                            </div>
                            {inspectedCounts && (
                              <div className="flex justify-between gap-2">
                                <dt className="text-slate-400">Views / Notes</dt>
                                <dd className="font-mono text-[10px] text-slate-800 tabular-nums">
                                  {inspectedCounts.viewCount} / {inspectedCounts.noteCount}
                                </dd>
                              </div>
                            )}
                          </dl>
                        </div>
                      )}

                      {/* Inline Delete Confirmation */}
                      {isConfirmingDelete && (
                        <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-2 py-1.5">
                          <span className="text-[11px] font-medium text-rose-800">
                            Delete dataset?
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-white"
                            >
                              No
                            </button>
                            <button
                              type="button"
                              disabled={busyId === ds.id}
                              onClick={() => void handleConfirmDelete(ds.id)}
                              className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-rose-700 disabled:opacity-60"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer Storage Meter */}
      <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-3">
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <HardDrive className="h-3.5 w-3.5 text-slate-400" />
            Browser Storage
          </span>
          <span className="font-mono text-[10px] text-slate-600 tabular-nums">
            {formatBytes(storageSummary.datasetTotalBytes)}
          </span>
        </div>
        {quotaRatio !== null && (
          <>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full rounded-full transition-all ${
                  quotaRatio > 85 ? 'bg-rose-500' : quotaRatio > 65 ? 'bg-amber-500' : 'bg-teal-600'
                }`}
                style={{ width: `${Math.max(quotaRatio, storageSummary.usedBytes > 0 ? 2 : 0)}%` }}
              />
            </div>
            <p className="mt-1 font-mono text-[10px] text-slate-400 tabular-nums">
              {formatBytes(storageSummary.usedBytes)} / {formatBytes(storageSummary.quotaBytes ?? 0)}{' '}
              quota
            </p>
          </>
        )}
        <p className="mt-1.5 text-[10px] text-slate-400">
          Stored locally in IndexedDB. Zero server uploads.
        </p>
      </div>
    </aside>
  );
}
