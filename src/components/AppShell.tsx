import { useState, type ReactNode } from 'react';
import {
  BarChart3,
  FileText,
  Layers,
  Lightbulb,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Table2,
  Upload,
} from 'lucide-react';
import type { DatasetMetadata, StorageSummary } from '../types/dataset';
import { SavedDatasetsSidebar } from './SavedDatasetsSidebar';

export type WorkspaceTab = 'preview' | 'eda' | 'insights' | 'schema' | 'notes';

interface AppShellProps {
  datasets: DatasetMetadata[];
  activeDataset: DatasetMetadata | null;
  storageSummary: StorageSummary;
  activeTab: WorkspaceTab;
  showUploader: boolean;
  onTabChange: (tab: WorkspaceTab) => void;
  onSelectDataset: (id: string) => void;
  onRenameDataset: (id: string, name: string) => Promise<void>;
  onDeleteDataset: (id: string) => Promise<void>;
  onOpenUploader: () => void;
  headerActions?: ReactNode;
  children: ReactNode;
}

const TABS: Array<{ id: WorkspaceTab; label: string; icon: typeof Table2 }> = [
  { id: 'preview', label: 'Data Preview', icon: Table2 },
  { id: 'eda', label: 'EDA Studio', icon: BarChart3 },
  { id: 'insights', label: 'Insights', icon: Lightbulb },
  { id: 'schema', label: 'Schema & Types', icon: Layers },
  { id: 'notes', label: 'Views & Notes', icon: FileText },
];

export function AppShell({
  datasets,
  activeDataset,
  storageSummary,
  activeTab,
  showUploader,
  onTabChange,
  onSelectDataset,
  onRenameDataset,
  onDeleteDataset,
  onOpenUploader,
  headerActions,
  children,
}: AppShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Mobile menu toggle */}
          <button
            type="button"
            aria-label="Open saved datasets"
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          {/* Desktop sidebar collapse toggle */}
          <button
            type="button"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 lg:inline-flex"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>

          {/* Brand */}
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white shadow-xs">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div className="leading-none">
              <span className="text-sm font-semibold tracking-tight text-slate-900">
                Antigravity EDA
              </span>
              <span className="ml-1.5 hidden rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-teal-800 uppercase sm:inline">
                v1.0
              </span>
            </div>
          </div>
        </div>

        {/* Center Tabs when dataset is active */}
        {activeDataset && !showUploader && (
          <nav
            aria-label="Workspace views"
            className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 md:flex"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  id={`tab-${tab.id}`}
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    isActive
                      ? 'bg-white text-teal-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${isActive ? 'text-teal-700' : 'text-slate-400'}`} />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        )}

        <div className="flex items-center gap-2">
          {headerActions}
          <button
            type="button"
            id="header-import-btn"
            onClick={onOpenUploader}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-teal-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Import Data</span>
          </button>
        </div>
      </header>

      {/* Mobile Tab Strip */}
      {activeDataset && !showUploader && (
        <nav
          aria-label="Workspace views mobile"
          className="flex items-center gap-1 border-b border-slate-200 bg-white px-3 py-1.5 md:hidden"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                  isActive
                    ? 'bg-teal-50 text-teal-900'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${isActive ? 'text-teal-700' : 'text-slate-400'}`} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Main Content Area */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Sidebar */}
        {!sidebarCollapsed && (
          <div className="hidden h-full lg:block">
            <SavedDatasetsSidebar
              datasets={datasets}
              activeDatasetId={activeDataset?.id ?? null}
              storageSummary={storageSummary}
              onSelect={onSelectDataset}
              onRename={onRenameDataset}
              onDelete={onDeleteDataset}
              onNewDataset={onOpenUploader}
            />
          </div>
        )}

        {/* Mobile Drawer Sidebar */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <button
              type="button"
              aria-label="Close sidebar overlay"
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            />
            <div className="relative z-10 h-full shadow-xl">
              <SavedDatasetsSidebar
                datasets={datasets}
                activeDatasetId={activeDataset?.id ?? null}
                storageSummary={storageSummary}
                onSelect={onSelectDataset}
                onRename={onRenameDataset}
                onDelete={onDeleteDataset}
                onNewDataset={onOpenUploader}
                onCloseMobile={() => setMobileOpen(false)}
              />
            </div>
          </div>
        )}

        {/* Workspace Main */}
        <main className="min-w-0 flex-1 overflow-hidden">{children}</main>
      </div>
    </div>
  );
}
