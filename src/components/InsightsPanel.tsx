import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Info,
  MessageSquarePlus,
  Pin,
  PinOff,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import type { InsightAnnotation, LoadedDataset } from '../types/dataset';
import { formatRelativeTime } from '../engine/formatters';
import { profileDataset } from '../engine/profiler';
import {
  generateInsights,
  type InsightActionTarget,
  type InsightCategory,
  type InsightSeverity,
} from '../engine/insightsEngine';
import { AiInsightsModal } from './AiInsightsModal';

interface InsightsPanelProps {
  dataset: LoadedDataset;
  annotations: InsightAnnotation[];
  onSaveAnnotation: (input: {
    insightId: string;
    pinned: boolean;
    note: string;
  }) => Promise<void>;
  onSaveAiSummaryNote: (title: string, content: string) => Promise<void>;
  onInspectInEda: (target: InsightActionTarget) => void;
}

type SeverityFilter = 'all' | InsightSeverity | 'pinned';

const SEVERITY_META: Record<
  InsightSeverity,
  { label: string; badgeClass: string; borderClass: string; icon: typeof AlertCircle }
> = {
  high_impact: {
    label: 'High Impact',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    borderClass: 'border-rose-200/80',
    icon: AlertCircle,
  },
  warning: {
    label: 'Warning',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    borderClass: 'border-amber-200/80',
    icon: AlertTriangle,
  },
  info: {
    label: 'Info',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    borderClass: 'border-slate-200',
    icon: Info,
  },
};

const CATEGORY_LABELS: Record<InsightCategory, string> = {
  correlation: 'Correlation',
  outlier: 'Outliers (IQR)',
  missing: 'Missing Values',
  near_constant: 'Near-Constant',
  skewness: 'Skewness',
  imbalance: 'Category Imbalance',
  duplicate: 'Duplicates',
};

export function InsightsPanel({
  dataset,
  annotations,
  onSaveAnnotation,
  onSaveAiSummaryNote,
  onInspectInEda,
}: InsightsPanelProps) {
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | InsightCategory>('all');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showAiModal, setShowAiModal] = useState(false);

  const profile = useMemo(() => profileDataset(dataset), [dataset]);
  const insights = useMemo(() => generateInsights(dataset, profile), [dataset, profile]);

  const annotationMap = useMemo(() => {
    const map = new Map<string, InsightAnnotation>();
    for (const ann of annotations) {
      map.set(ann.insightId, ann);
    }
    return map;
  }, [annotations]);

  const counts = useMemo(() => {
    let high = 0;
    let warning = 0;
    let info = 0;
    let pinned = 0;
    for (const ins of insights) {
      if (ins.severity === 'high_impact') high++;
      else if (ins.severity === 'warning') warning++;
      else info++;
      if (annotationMap.get(ins.id)?.pinned) pinned++;
    }
    return { total: insights.length, high, warning, info, pinned };
  }, [insights, annotationMap]);

  const visibleInsights = useMemo(() => {
    const filtered = insights.filter((ins) => {
      const ann = annotationMap.get(ins.id);
      if (severityFilter === 'pinned' && !ann?.pinned) return false;
      if (
        severityFilter !== 'all' &&
        severityFilter !== 'pinned' &&
        ins.severity !== severityFilter
      ) {
        return false;
      }
      if (categoryFilter !== 'all' && ins.category !== categoryFilter) return false;
      return true;
    });

    // Float pinned insights to the top while preserving deterministic rank order
    return [...filtered].sort((a, b) => {
      const aPinned = annotationMap.get(a.id)?.pinned ? 1 : 0;
      const bPinned = annotationMap.get(b.id)?.pinned ? 1 : 0;
      return bPinned - aPinned;
    });
  }, [insights, annotationMap, severityFilter, categoryFilter]);

  const handleTogglePin = async (insightId: string) => {
    const existing = annotationMap.get(insightId);
    setBusyId(insightId);
    try {
      await onSaveAnnotation({
        insightId,
        pinned: !(existing?.pinned ?? false),
        note: existing?.note ?? '',
      });
    } finally {
      setBusyId(null);
    }
  };

  const openNoteEditor = (insightId: string) => {
    const existing = annotationMap.get(insightId);
    setEditingNoteId(insightId);
    setDraftNote(existing?.note ?? '');
  };

  const handleSaveNote = async (insightId: string) => {
    const existing = annotationMap.get(insightId);
    setBusyId(insightId);
    try {
      await onSaveAnnotation({
        insightId,
        pinned: existing?.pinned ?? false,
        note: draftNote,
      });
      setEditingNoteId(null);
      setDraftNote('');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight text-slate-900">
              Automated Insights · {dataset.metadata.name}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-800">
              <WifiOff className="h-2.5 w-2.5" />
              100% Offline Rules
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Deterministic scan for correlations (|r| ≥ 0.7), IQR outliers, missing/near-constant
            fields, skewness, and category imbalances.
          </p>
        </div>

        <button
          type="button"
          id="open-ai-insights-btn"
          onClick={() => setShowAiModal(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-900 transition hover:border-teal-300 hover:bg-teal-100"
        >
          <Sparkles className="h-3.5 w-3.5 text-teal-700" />
          Enhance with Gemini API
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All', count: counts.total },
              { id: 'high_impact', label: 'High Impact', count: counts.high },
              { id: 'warning', label: 'Warning', count: counts.warning },
              { id: 'info', label: 'Info', count: counts.info },
              { id: 'pinned', label: 'Pinned', count: counts.pinned },
            ] as Array<{ id: SeverityFilter; label: string; count: number }>
          ).map((pill) => {
            const active = severityFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                id={`insights-filter-${pill.id}`}
                onClick={() => setSeverityFilter(pill.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'border-teal-600 bg-teal-700 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {pill.id === 'pinned' && <Pin className="h-3 w-3" />}
                {pill.label}
                <span
                  className={`rounded px-1 py-0.2 font-mono text-[10px] tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>

        <label className="flex items-center gap-1.5 text-xs text-slate-500">
          <span>Type</span>
          <select
            aria-label="Filter insights by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | InsightCategory)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-teal-400 focus:outline-none"
          >
            <option value="all">All categories</option>
            {(Object.keys(CATEGORY_LABELS) as InsightCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Insight Cards List */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {insights.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h2 className="text-sm font-semibold text-slate-900">
              No automated anomalies flagged
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              This dataset has no strong correlations (|r| ≥ 0.7), IQR outliers, high missingness
              (&gt;15%), near-constant fields (&gt;95%), heavy skewness (|skew| &gt; 1.5), or sharp
              category imbalances.
            </p>
          </div>
        ) : visibleInsights.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              No insights match the active filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSeverityFilter('all');
                setCategoryFilter('all');
              }}
              className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50"
            >
              Show all {insights.length} insights
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleInsights.map((ins) => {
              const sev = SEVERITY_META[ins.severity];
              const SevIcon = sev.icon;
              const ann = annotationMap.get(ins.id);
              const isPinned = Boolean(ann?.pinned);
              const isEditing = editingNoteId === ins.id;
              const hasSavedNote = Boolean(ann?.note);

              return (
                <article
                  key={ins.id}
                  className={`rounded-xl border bg-white p-4 transition ${
                    isPinned
                      ? 'border-teal-300 ring-1 ring-teal-200/70'
                      : sev.borderClass
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${sev.badgeClass}`}
                      >
                        <SevIcon className="h-3 w-3" />
                        {sev.label}
                      </span>
                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                        {CATEGORY_LABELS[ins.category]}
                      </span>
                      {isPinned && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                          <Pin className="h-2.5 w-2.5" />
                          Pinned
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busyId === ins.id}
                        onClick={() => void handleTogglePin(ins.id)}
                        title={isPinned ? 'Unpin insight' : 'Pin insight'}
                        aria-label={isPinned ? `Unpin ${ins.title}` : `Pin ${ins.title}`}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          isPinned
                            ? 'border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        {isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                        {isPinned ? 'Unpin' : 'Pin'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          isEditing ? setEditingNoteId(null) : openNoteEditor(ins.id)
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                      >
                        <MessageSquarePlus className="h-3 w-3" />
                        {hasSavedNote ? 'Edit Note' : 'Add Note'}
                      </button>

                      {ins.action && (
                        <button
                          type="button"
                          onClick={() => onInspectInEda(ins.action!)}
                          className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50/70 px-2 py-1 text-[11px] font-medium text-teal-800 transition hover:bg-teal-100"
                        >
                          Inspect
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 className="mt-2.5 text-sm font-semibold text-slate-900">{ins.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{ins.summary}</p>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    <span className="font-medium text-slate-700">Recommendation:</span>{' '}
                    {ins.recommendation}
                  </p>

                  {/* Metrics Pills */}
                  {ins.metrics.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {ins.metrics.map((m) => (
                        <div
                          key={m.label}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                        >
                          <span className="text-slate-500">{m.label}:</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {m.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Existing Saved Analyst Note */}
                  {!isEditing && hasSavedNote && ann && (
                    <div className="mt-3 rounded-lg border border-teal-200/70 bg-teal-50/40 px-3 py-2">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-teal-800">
                        <span>Analyst Note</span>
                        <span className="text-teal-600">{formatRelativeTime(ann.updatedAt)}</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-xs text-slate-800">{ann.note}</p>
                    </div>
                  )}

                  {/* Inline Note Editor */}
                  {isEditing && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <label htmlFor={`note-${ins.id}`} className="sr-only">
                        Analyst note for {ins.title}
                      </label>
                      <textarea
                        id={`note-${ins.id}`}
                        rows={2}
                        autoFocus
                        value={draftNote}
                        onChange={(e) => setDraftNote(e.target.value)}
                        placeholder="Add context, domain explanation, or action items (saved to IndexedDB)..."
                        className="w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-teal-400 focus:outline-none"
                      />
                      <div className="mt-2 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70"
                        >
                          <X className="h-3 w-3" />
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyId === ins.id}
                          onClick={() => void handleSaveNote(ins.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                        >
                          <Check className="h-3 w-3" />
                          Save Note
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Optional BYOK Gemini Modal */}
      {showAiModal && (
        <AiInsightsModal
          dataset={dataset}
          profile={profile}
          insights={insights}
          onClose={() => setShowAiModal(false)}
          onSaveAsNote={onSaveAiSummaryNote}
        />
      )}
    </div>
  );
}
