import { useState } from 'react';
import {
  Bookmark,
  FilePlus2,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  DatasetMetadata,
  SavedFilterView,
  WorkspaceNote,
} from '../types/dataset';
import { formatBytes, formatRelativeTime } from '../engine/formatters';
import { getEffectiveColumnType } from '../engine/schemaInference';

interface WorkspaceNotesPanelProps {
  metadata: DatasetMetadata;
  savedViews: SavedFilterView[];
  notes: WorkspaceNote[];
  onApplyView: (view: SavedFilterView) => void;
  onDeleteView: (id: string) => Promise<void>;
  onSaveNote: (input: { id?: string; title: string; content: string }) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
}

function buildSnapshotNoteContent(metadata: DatasetMetadata): string {
  const typeCounts = metadata.schema.reduce<Record<string, number>>((acc, col) => {
    const t = getEffectiveColumnType(col, metadata.columnOverrides);
    acc[t] = (acc[t] ?? 0) + 1;
    return acc;
  }, {});

  const missingCols = metadata.schema
    .filter((c) => c.nullCount > 0)
    .sort((a, b) => b.nullCount - a.nullCount)
    .slice(0, 5);

  const lines: string[] = [
    `Dataset: ${metadata.name} (${metadata.sourceFileName})`,
    `Shape: ${metadata.rowCount.toLocaleString()} rows × ${metadata.columnCount} columns`,
    `Footprint: ${formatBytes(metadata.memoryBytes)} in memory · ${formatBytes(metadata.storageBytes)} in IndexedDB`,
    `Types: ${Object.entries(typeCounts).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}`,
  ];

  if (missingCols.length > 0) {
    lines.push(
      '',
      'Columns with missing values:',
      ...missingCols.map((c) => `- ${c.name}: ${c.nullCount} missing (${c.nullPct}%)`),
    );
  } else {
    lines.push('', 'No missing values detected.');
  }

  if (metadata.warnings.length > 0) {
    lines.push('', 'Quality warnings:', ...metadata.warnings.slice(0, 6).map((w) => `- ${w}`));
  }

  return lines.join('\n');
}

export function WorkspaceNotesPanel({
  metadata,
  savedViews,
  notes,
  onApplyView,
  onDeleteView,
  onSaveNote,
  onDeleteNote,
}: WorkspaceNotesPanelProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const handleCreateNote = async () => {
    if (!content.trim() && !title.trim()) return;
    setIsSaving(true);
    try {
      await onSaveNote({
        title: title.trim() || 'Analysis Note',
        content: content.trim(),
      });
      setTitle('');
      setContent('');
    } finally {
      setIsSaving(false);
    }
  };

  const handleGenerateSnapshot = async () => {
    setIsSaving(true);
    try {
      await onSaveNote({
        title: `Snapshot: ${metadata.name}`,
        content: buildSnapshotNoteContent(metadata),
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="grid h-full min-h-0 gap-5 overflow-y-auto p-4 sm:p-5 lg:grid-cols-12">
      {/* Saved Filter Views */}
      <section className="space-y-3 lg:col-span-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">Saved Filter Views</h2>
          </div>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600 tabular-nums">
            {savedViews.length}
          </span>
        </div>

        <div className="space-y-2">
          {savedViews.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              No saved filter views yet. Search or sort in the Data Preview tab and click{' '}
              <span className="font-medium text-teal-800">Save View</span>.
            </div>
          ) : (
            savedViews.map((view) => (
              <div
                key={view.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{view.name}</p>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    {view.searchQuery ? `Search: "${view.searchQuery}"` : 'All rows'}
                    {view.sortColumn ? ` · Sort: ${view.sortColumn} (${view.sortDirection})` : ''}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Saved {formatRelativeTime(view.updatedAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onApplyView(view)}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1.5 text-xs font-medium text-teal-800 transition hover:bg-teal-100"
                  >
                    <Play className="h-3 w-3" />
                    Apply
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete view ${view.name}`}
                    onClick={() => void onDeleteView(view.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Persisted Notes */}
      <section className="space-y-3 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FilePlus2 className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">Dataset Notes</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600 tabular-nums">
              {notes.length}
            </span>
          </div>
          <button
            type="button"
            id="generate-snapshot-note-btn"
            disabled={isSaving}
            onClick={() => void handleGenerateSnapshot()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-medium text-teal-800 transition hover:bg-teal-100 disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Generate Snapshot Note
          </button>
        </div>

        {/* New Note Composer */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Note title (e.g., Missing value findings)"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-teal-400 focus:bg-white focus:outline-none"
          />
          <textarea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Record observations, data quality issues, or follow-up questions..."
            className="mt-2 w-full resize-y rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-teal-400 focus:bg-white focus:outline-none"
          />
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              disabled={isSaving || (!title.trim() && !content.trim())}
              onClick={() => void handleCreateNote()}
              className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-teal-800 disabled:opacity-50"
            >
              Save Note
            </button>
          </div>
        </div>

        {/* Saved Notes List */}
        <div className="space-y-2.5">
          {notes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              No notes saved for this dataset yet. Notes persist in IndexedDB across refreshes.
            </div>
          ) : (
            notes.map((note) => (
              <article
                key={note.id}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{note.title}</h3>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Updated {formatRelativeTime(note.updatedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete note ${note.title}`}
                    onClick={() => void onDeleteNote(note.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {note.content && (
                  <pre className="mt-2.5 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700">
                    {note.content}
                  </pre>
                )}
              </article>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
