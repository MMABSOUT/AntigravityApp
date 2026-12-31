import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import type {
  ColumnType,
  DatasetMetadata,
  InsightAnnotation,
  LoadedDataset,
  SavedFilterView,
  SortDirection,
  StorageSummary,
  WorkspaceNote,
} from './types/dataset';
import {
  deleteDataset,
  deleteFilterView,
  deleteNote,
  getActiveDatasetId,
  getStorageSummary,
  listDatasets,
  listFilterViews,
  listInsightAnnotations,
  listNotes,
  loadDataset,
  renameDataset,
  saveDataset,
  saveFilterView,
  saveInsightAnnotation,
  saveNote,
  setActiveDatasetId,
  updateColumnOverride,
} from './storage/workspaceStore';
import {
  dropColumn,
  dropDuplicateRows,
  fillMissingValues,
  type FillStrategy,
} from './engine/profiler';
import type { InsightActionTarget } from './engine/insightsEngine';
import { AppShell, type WorkspaceTab } from './components/AppShell';
import { DataUploader } from './components/DataUploader';
import { DataPreviewGrid } from './components/DataPreviewGrid';
import { EdaDashboard, type EdaJumpRequest } from './components/EdaDashboard';
import { ExportMenu } from './components/ExportMenu';
import { InsightsPanel } from './components/InsightsPanel';
import { SchemaPanel } from './components/SchemaPanel';
import { WorkspaceNotesPanel } from './components/WorkspaceNotesPanel';

interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

const EMPTY_STORAGE: StorageSummary = {
  usedBytes: 0,
  quotaBytes: null,
  datasetTotalBytes: 0,
};

export function App() {
  const [isInitializing, setIsInitializing] = useState(true);
  const [datasets, setDatasets] = useState<DatasetMetadata[]>([]);
  const [activeDataset, setActiveDataset] = useState<LoadedDataset | null>(null);
  const [savedViews, setSavedViews] = useState<SavedFilterView[]>([]);
  const [notes, setNotes] = useState<WorkspaceNote[]>([]);
  const [insightAnnotations, setInsightAnnotations] = useState<InsightAnnotation[]>([]);
  const [storageSummary, setStorageSummary] = useState<StorageSummary>(EMPTY_STORAGE);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('preview');
  const [showUploader, setShowUploader] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection | null>(null);
  const [undoStack, setUndoStack] = useState<LoadedDataset[]>([]);
  const [edaJump, setEdaJump] = useState<EdaJumpRequest | null>(null);

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    const id = Date.now();
    setToast({ id, kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3600);
  }, []);

  const refreshSidebarAndStorage = useCallback(async () => {
    const [list, summary] = await Promise.all([listDatasets(), getStorageSummary()]);
    setDatasets(list);
    setStorageSummary(summary);
    return list;
  }, []);

  const hydrateDatasetExtras = useCallback(async (datasetId: string) => {
    const [views, dsNotes, dsAnnotations] = await Promise.all([
      listFilterViews(datasetId),
      listNotes(datasetId),
      listInsightAnnotations(datasetId),
    ]);
    setSavedViews(views);
    setNotes(dsNotes);
    setInsightAnnotations(dsAnnotations);
  }, []);

  // Restore persisted workspace from IndexedDB on initial load
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const list = await refreshSidebarAndStorage();
        const savedActiveId = await getActiveDatasetId();
        const targetId =
          savedActiveId && list.some((d) => d.id === savedActiveId)
            ? savedActiveId
            : list[0]?.id ?? null;

        if (targetId && !cancelled) {
          const loaded = await loadDataset(targetId);
          if (loaded && !cancelled) {
            setActiveDataset(loaded);
            await hydrateDatasetExtras(targetId);
          }
        }
      } catch (err) {
        if (!cancelled) {
          showToast(
            'error',
            err instanceof Error ? err.message : 'Unable to restore saved workspace.',
          );
        }
      } finally {
        if (!cancelled) setIsInitializing(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [refreshSidebarAndStorage, hydrateDatasetExtras, showToast]);

  const handleImportDataset = async (dataset: LoadedDataset) => {
    try {
      const savedMeta = await saveDataset(dataset);
      const loaded: LoadedDataset = { metadata: savedMeta, rows: dataset.rows };
      setActiveDataset(loaded);
      setSearchQuery('');
      setSortColumn(null);
      setSortDirection(null);
      setUndoStack([]);
      setActiveTab('preview');
      setShowUploader(false);
      await Promise.all([refreshSidebarAndStorage(), hydrateDatasetExtras(savedMeta.id)]);
      showToast('success', `Saved "${savedMeta.name}" (${savedMeta.rowCount.toLocaleString()} rows).`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save dataset.');
      throw err;
    }
  };

  const handleSelectDataset = async (id: string) => {
    if (activeDataset?.metadata.id === id && !showUploader) return;
    try {
      const loaded = await loadDataset(id);
      if (!loaded) {
        showToast('error', 'Dataset could not be found in browser storage.');
        await refreshSidebarAndStorage();
        return;
      }
      setActiveDataset(loaded);
      setSearchQuery('');
      setSortColumn(null);
      setSortDirection(null);
      setUndoStack([]);
      setShowUploader(false);
      await Promise.all([setActiveDatasetId(id), hydrateDatasetExtras(id)]);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load dataset.');
    }
  };

  const handleRenameDataset = async (id: string, name: string) => {
    const updated = await renameDataset(id, name);
    if (!updated) return;
    setDatasets((prev) => prev.map((ds) => (ds.id === id ? updated : ds)));
    setActiveDataset((prev) =>
      prev && prev.metadata.id === id ? { ...prev, metadata: updated } : prev,
    );
    showToast('success', `Renamed dataset to "${updated.name}".`);
  };

  const handleDeleteDataset = async (id: string) => {
    try {
      await deleteDataset(id);
      const remaining = await refreshSidebarAndStorage();
      if (activeDataset?.metadata.id === id) {
        const nextId = remaining[0]?.id ?? null;
        if (nextId) {
          const nextLoaded = await loadDataset(nextId);
          setActiveDataset(nextLoaded);
          if (nextLoaded) {
            await Promise.all([setActiveDatasetId(nextId), hydrateDatasetExtras(nextId)]);
          } else {
            setSavedViews([]);
            setNotes([]);
            setInsightAnnotations([]);
          }
        } else {
          setActiveDataset(null);
          setSavedViews([]);
          setNotes([]);
          setInsightAnnotations([]);
          setShowUploader(true);
        }
        setSearchQuery('');
        setSortColumn(null);
        setSortDirection(null);
        setUndoStack([]);
      }
      showToast('success', 'Dataset deleted from browser storage.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete dataset.');
    }
  };

  const commitCleanedDataset = async (
    previous: LoadedDataset,
    next: LoadedDataset,
    summary: string,
  ) => {
    const savedMeta = await saveDataset(next);
    setUndoStack((stack) => [...stack.slice(-4), previous]);
    setActiveDataset({ metadata: savedMeta, rows: next.rows });
    setSortColumn((prev) =>
      prev && savedMeta.schema.some((c) => c.name === prev) ? prev : null,
    );
    await refreshSidebarAndStorage();
    showToast('success', summary);
  };

  const handleDropDuplicates = async () => {
    if (!activeDataset) return;
    try {
      const result = dropDuplicateRows(activeDataset);
      if (result.affectedCount === 0) {
        showToast('success', result.summary);
        return;
      }
      await commitCleanedDataset(activeDataset, result.dataset, result.summary);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to drop duplicates.');
    }
  };

  const handleFillMissing = async (columnName: string, strategy: FillStrategy) => {
    if (!activeDataset) return;
    try {
      const result = fillMissingValues(activeDataset, columnName, strategy);
      if (result.affectedCount === 0) {
        showToast('success', result.summary);
        return;
      }
      await commitCleanedDataset(activeDataset, result.dataset, result.summary);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to fill missing values.');
    }
  };

  const handleDropColumn = async (columnName: string) => {
    if (!activeDataset) return;
    try {
      const result = dropColumn(activeDataset, columnName);
      await commitCleanedDataset(activeDataset, result.dataset, result.summary);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to drop column.');
    }
  };

  const handleUndoLastClean = async () => {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    try {
      const savedMeta = await saveDataset(previous);
      setUndoStack((stack) => stack.slice(0, -1));
      setActiveDataset({ metadata: savedMeta, rows: previous.rows });
      await refreshSidebarAndStorage();
      showToast('success', 'Restored dataset state prior to last cleaning action.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to undo cleaning action.');
    }
  };

  const handleOverrideColumnType = async (columnName: string, type: ColumnType | null) => {
    if (!activeDataset) return;
    try {
      const updated = await updateColumnOverride(activeDataset.metadata.id, columnName, type);
      if (!updated) return;
      setActiveDataset((prev) => (prev ? { ...prev, metadata: updated } : prev));
      setDatasets((prev) => prev.map((ds) => (ds.id === updated.id ? updated : ds)));
      showToast(
        'success',
        type
          ? `Set "${columnName}" type to ${type}.`
          : `Reset "${columnName}" to inferred type.`,
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save column override.');
    }
  };

  const handleSaveView = async (name: string) => {
    if (!activeDataset) return;
    try {
      await saveFilterView({
        datasetId: activeDataset.metadata.id,
        name,
        searchQuery,
        sortColumn,
        sortDirection,
      });
      setSavedViews(await listFilterViews(activeDataset.metadata.id));
      showToast('success', `Saved view "${name}".`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save filter view.');
    }
  };

  const handleApplyView = (view: SavedFilterView) => {
    setSearchQuery(view.searchQuery);
    setSortColumn(view.sortColumn);
    setSortDirection(view.sortDirection);
    setActiveTab('preview');
    showToast('success', `Applied view "${view.name}".`);
  };

  const handleDeleteView = async (id: string) => {
    if (!activeDataset) return;
    try {
      await deleteFilterView(id);
      setSavedViews(await listFilterViews(activeDataset.metadata.id));
      showToast('success', 'Saved view deleted.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete view.');
    }
  };

  const handleSaveNote = async (input: { id?: string; title: string; content: string }) => {
    if (!activeDataset) return;
    try {
      await saveNote({
        id: input.id,
        datasetId: activeDataset.metadata.id,
        title: input.title,
        content: input.content,
      });
      setNotes(await listNotes(activeDataset.metadata.id));
      showToast('success', `Saved note "${input.title}".`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save note.');
    }
  };

  const handleDeleteNote = async (id: string) => {
    if (!activeDataset) return;
    try {
      await deleteNote(id);
      setNotes(await listNotes(activeDataset.metadata.id));
      showToast('success', 'Note deleted.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete note.');
    }
  };

  const handleSaveInsightAnnotation = async (input: {
    insightId: string;
    pinned: boolean;
    note: string;
  }) => {
    if (!activeDataset) return;
    try {
      await saveInsightAnnotation({
        datasetId: activeDataset.metadata.id,
        insightId: input.insightId,
        pinned: input.pinned,
        note: input.note,
      });
      setInsightAnnotations(await listInsightAnnotations(activeDataset.metadata.id));
      showToast(
        'success',
        input.pinned ? 'Insight saved to workspace.' : 'Insight annotation updated.',
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save insight annotation.');
    }
  };

  const handleSaveAiSummaryNote = async (title: string, content: string) => {
    if (!activeDataset) return;
    await handleSaveNote({ title, content });
  };

  const handleInspectInEda = (target: InsightActionTarget) => {
    setEdaJump({ ...target, nonce: Date.now() });
    setActiveTab('eda');
  };

  const isShowingUploader = showUploader || !activeDataset;
  const isFiltered = Boolean(searchQuery.trim());

  const filteredPreviewRows = useMemo(() => {
    if (!activeDataset) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeDataset.rows;
    const cols = activeDataset.metadata.schema;
    return activeDataset.rows.filter((row) =>
      cols.some((c) => {
        const val = row[c.name];
        return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
      }),
    );
  }, [activeDataset, searchQuery]);

  return (
    <AppShell
      datasets={datasets}
      activeDataset={activeDataset?.metadata ?? null}
      storageSummary={storageSummary}
      activeTab={activeTab}
      showUploader={isShowingUploader}
      onTabChange={setActiveTab}
      onSelectDataset={(id) => void handleSelectDataset(id)}
      onRenameDataset={handleRenameDataset}
      onDeleteDataset={handleDeleteDataset}
      onOpenUploader={() => setShowUploader(true)}
      headerActions={
        activeDataset && !isShowingUploader ? (
          <ExportMenu
            dataset={activeDataset}
            filteredRows={filteredPreviewRows}
            isFiltered={isFiltered}
            annotations={insightAnnotations}
            notes={notes}
            onNotify={showToast}
          />
        ) : null
      }
    >
      {isInitializing ? (
        <div className="flex h-full items-center justify-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-teal-700" />
          Restoring workspace from IndexedDB...
        </div>
      ) : isShowingUploader ? (
        <div className="h-full overflow-y-auto">
          <DataUploader
            onImport={handleImportDataset}
            onCancel={activeDataset ? () => setShowUploader(false) : undefined}
          />
        </div>
      ) : activeTab === 'preview' ? (
        <DataPreviewGrid
          dataset={activeDataset}
          savedViews={savedViews}
          searchQuery={searchQuery}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSearchChange={setSearchQuery}
          onSortChange={(col, dir) => {
            setSortColumn(col);
            setSortDirection(dir);
          }}
          onOverrideColumnType={handleOverrideColumnType}
          onSaveView={handleSaveView}
          onApplyView={handleApplyView}
          onOpenSchemaTab={() => setActiveTab('schema')}
        />
      ) : activeTab === 'eda' ? (
        <EdaDashboard
          dataset={activeDataset}
          canUndo={undoStack.length > 0}
          initialJump={edaJump}
          onDropDuplicates={handleDropDuplicates}
          onFillMissing={handleFillMissing}
          onDropColumn={handleDropColumn}
          onUndoLastClean={handleUndoLastClean}
          onNotify={showToast}
        />
      ) : activeTab === 'insights' ? (
        <InsightsPanel
          dataset={activeDataset}
          annotations={insightAnnotations}
          onSaveAnnotation={handleSaveInsightAnnotation}
          onSaveAiSummaryNote={handleSaveAiSummaryNote}
          onInspectInEda={handleInspectInEda}
        />
      ) : activeTab === 'schema' ? (
        <SchemaPanel
          metadata={activeDataset.metadata}
          onOverrideColumnType={handleOverrideColumnType}
        />
      ) : (
        <WorkspaceNotesPanel
          metadata={activeDataset.metadata}
          savedViews={savedViews}
          notes={notes}
          onApplyView={handleApplyView}
          onDeleteView={handleDeleteView}
          onSaveNote={handleSaveNote}
          onDeleteNote={handleDeleteNote}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
            toast.kind === 'success'
              ? 'border-teal-200 bg-white text-slate-800'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {toast.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span className="min-w-0 flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <SpeedInsights />
    </AppShell>
  );
}
