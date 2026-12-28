import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart2,
  BoxSelect,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Download,
  Grid,
  LineChart,
  Play,
  RotateCcw,
  Rows3,
  ScatterChart,
  SearchCode,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { LoadedDataset } from '../types/dataset';
import { formatBytes, formatNumber, isNullishCell } from '../engine/formatters';
import {
  computeCorrelationMatrix,
  profileDataset,
  type FillStrategy,
} from '../engine/profiler';
import { buildSampleQueries, executeQuery, type QueryResult } from '../engine/queryEngine';
import type { InsightActionTarget } from '../engine/insightsEngine';
import {
  exportChartPng,
  exportChartSvg,
  renderCorrelationMatrixSvg,
} from '../engine/exporter';
import { getEffectiveColumnType } from '../engine/schemaInference';
import { ColumnTypeBadge } from './ColumnTypeBadge';
import { HistogramChart } from './charts/HistogramChart';
import { BoxPlotChart } from './charts/BoxPlotChart';
import { CategoryBarChart, type BarAggregation } from './charts/CategoryBarChart';
import { ScatterPlotChart } from './charts/ScatterPlotChart';
import {
  TimeSeriesChart,
  type TimeAggregation,
  type TimeBucket,
} from './charts/TimeSeriesChart';
import { CorrelationHeatmap } from './charts/CorrelationHeatmap';
import { ChartEmptyState } from './charts/chartUtils';

type EdaSubTab = 'overview' | 'visuals' | 'correlation';
type ChartKind = 'histogram' | 'boxplot' | 'bar' | 'scatter' | 'timeseries';

export interface EdaJumpRequest extends InsightActionTarget {
  nonce: number;
}

interface EdaDashboardProps {
  dataset: LoadedDataset;
  canUndo: boolean;
  initialJump?: EdaJumpRequest | null;
  onDropDuplicates: () => Promise<void>;
  onFillMissing: (columnName: string, strategy: FillStrategy) => Promise<void>;
  onDropColumn: (columnName: string) => Promise<void>;
  onUndoLastClean: () => Promise<void>;
  onNotify?: (kind: 'success' | 'error', message: string) => void;
}

const CHART_TABS: Array<{ id: ChartKind; label: string; icon: typeof BarChart2 }> = [
  { id: 'histogram', label: 'Histogram', icon: BarChart2 },
  { id: 'boxplot', label: 'Box Plot', icon: BoxSelect },
  { id: 'bar', label: 'Bar Chart', icon: Activity },
  { id: 'scatter', label: 'Scatter Plot', icon: ScatterChart },
  { id: 'timeseries', label: 'Time-Series', icon: LineChart },
];

const QUERY_PAGE_SIZE = 25;

export function EdaDashboard({
  dataset,
  canUndo,
  initialJump,
  onDropDuplicates,
  onFillMissing,
  onDropColumn,
  onUndoLastClean,
  onNotify,
}: EdaDashboardProps) {
  const [subTab, setSubTab] = useState<EdaSubTab>('overview');
  const [isCleaning, setIsCleaning] = useState(false);
  const [confirmDropCol, setConfirmDropCol] = useState<string | null>(null);
  const [isExportingChart, setIsExportingChart] = useState(false);
  const chartContainerRef = useRef<HTMLDivElement>(null);

  const profile = useMemo(() => profileDataset(dataset), [dataset]);

  const numericCols = useMemo(
    () => profile.columns.filter((c) => c.type === 'numeric').map((c) => c.name),
    [profile.columns],
  );
  const catCols = useMemo(
    () =>
      profile.columns
        .filter((c) => c.type === 'categorical' || c.type === 'boolean')
        .map((c) => c.name),
    [profile.columns],
  );
  const dateCols = useMemo(
    () => profile.columns.filter((c) => c.type === 'date').map((c) => c.name),
    [profile.columns],
  );
  const allColNames = useMemo(() => profile.columns.map((c) => c.name), [profile.columns]);

  // Visual Explorer state
  const [chartKind, setChartKind] = useState<ChartKind>('histogram');
  const [histCol, setHistCol] = useState('');
  const [histBins, setHistBins] = useState(14);

  const [boxNumCol, setBoxNumCol] = useState('');
  const [boxGroupCol, setBoxGroupCol] = useState('');

  const [barCatCol, setBarCatCol] = useState('');
  const [barValCol, setBarValCol] = useState('');
  const [barAgg, setBarAgg] = useState<BarAggregation>('count');
  const [barTopN, setBarTopN] = useState(10);
  const [barIncludeNulls, setBarIncludeNulls] = useState(false);

  const [scatterX, setScatterX] = useState('');
  const [scatterY, setScatterY] = useState('');
  const [scatterColor, setScatterColor] = useState('');
  const [showTrendline, setShowTrendline] = useState(true);

  const [tsDateCol, setTsDateCol] = useState('');
  const [tsValCol, setTsValCol] = useState('');
  const [tsGroupCol, setTsGroupCol] = useState('');
  const [tsBucket, setTsBucket] = useState<TimeBucket>('day');
  const [tsAgg, setTsAgg] = useState<TimeAggregation>('mean');

  // Correlation & Query state
  const [queryText, setQueryText] = useState('SELECT * FROM data LIMIT 50');
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [queryPage, setQueryPage] = useState(1);
  const [corrScope, setCorrScope] = useState<'full' | 'filtered'>('full');

  const sampleQueries = useMemo(() => buildSampleQueries(dataset), [dataset]);

  // Keep chart selections valid when dataset or column overrides change
  useEffect(() => {
    setHistCol((prev) => (numericCols.includes(prev) ? prev : numericCols[0] ?? ''));
    setBoxNumCol((prev) => (numericCols.includes(prev) ? prev : numericCols[0] ?? ''));
    setBoxGroupCol((prev) => (prev && catCols.includes(prev) ? prev : ''));

    setBarCatCol((prev) =>
      allColNames.includes(prev) ? prev : catCols[0] ?? allColNames[0] ?? '',
    );
    setBarValCol((prev) => (prev && numericCols.includes(prev) ? prev : numericCols[0] ?? ''));

    setScatterX((prev) => (numericCols.includes(prev) ? prev : numericCols[0] ?? ''));
    setScatterY((prev) =>
      numericCols.includes(prev) ? prev : numericCols[1] ?? numericCols[0] ?? '',
    );
    setScatterColor((prev) => (prev && catCols.includes(prev) ? prev : ''));

    setTsDateCol((prev) => (dateCols.includes(prev) ? prev : dateCols[0] ?? ''));
    setTsValCol((prev) => (prev && numericCols.includes(prev) ? prev : numericCols[0] ?? ''));
    setTsGroupCol((prev) => (prev && catCols.includes(prev) ? prev : ''));
  }, [dataset.metadata.id, numericCols, catCols, dateCols, allColNames]);

  // Reset query state when switching datasets
  useEffect(() => {
    const initialQuery = '';
    setQueryText(initialQuery);
    setQueryResult(null);
    setQueryPage(1);
    setCorrScope('full');
    setConfirmDropCol(null);
  }, [dataset.metadata.id]);

  // Apply deep-link jump from Insights cards
  useEffect(() => {
    if (!initialJump) return;
    if (initialJump.chart === 'overview') {
      setSubTab('overview');
      return;
    }
    setSubTab('visuals');
    setChartKind(initialJump.chart);
    if (initialJump.chart === 'histogram' && initialJump.xColumn) {
      setHistCol(initialJump.xColumn);
    } else if (initialJump.chart === 'boxplot' && initialJump.xColumn) {
      setBoxNumCol(initialJump.xColumn);
    } else if (initialJump.chart === 'bar' && initialJump.xColumn) {
      setBarCatCol(initialJump.xColumn);
      setBarAgg('count');
    } else if (initialJump.chart === 'scatter' && initialJump.xColumn && initialJump.yColumn) {
      setScatterX(initialJump.xColumn);
      setScatterY(initialJump.yColumn);
    }
  }, [initialJump]);

  // Keep correlation heatmap fresh if user switches to filtered scope
  const activeCorrelationMatrix = useMemo(() => {
    if (corrScope === 'filtered' && queryResult && queryResult.ok && !queryResult.isAggregated) {
      const cols = queryResult.columns.map((name) => {
        const schemaCol = dataset.metadata.schema.find((s) => s.name === name);
        const type = schemaCol
          ? getEffectiveColumnType(schemaCol, dataset.metadata.columnOverrides)
          : 'numeric';
        return { name, type };
      });
      return computeCorrelationMatrix(queryResult.rows, cols);
    }
    return profile.correlationMatrix;
  }, [corrScope, queryResult, dataset.metadata, profile.correlationMatrix]);

  const runAction = async (fn: () => Promise<void>) => {
    setIsCleaning(true);
    try {
      await fn();
    } finally {
      setIsCleaning(false);
    }
  };

  const handleRunQuery = (overrideQuery?: string) => {
    const nextText = overrideQuery !== undefined ? overrideQuery : queryText;
    if (overrideQuery !== undefined) setQueryText(overrideQuery);
    const result = executeQuery(dataset, nextText);
    setQueryResult(result);
    setQueryPage(1);
    if (result.ok && nextText.trim() && !result.isAggregated) {
      setCorrScope('filtered');
    } else if (!nextText.trim()) {
      setCorrScope('full');
    }
  };

  const handleHeatmapPairSelect = (xCol: string, yCol: string) => {
    setScatterX(xCol);
    setScatterY(yCol);
    setChartKind('scatter');
    setSubTab('visuals');
  };

  const handleExportActiveChart = async (format: 'png' | 'svg') => {
    const svg = chartContainerRef.current?.querySelector('svg');
    if (!svg) {
      onNotify?.('error', 'No active chart SVG is available to export.');
      return;
    }
    const labelMap: Record<ChartKind, string> = {
      histogram: `${histCol || 'histogram'}-histogram`,
      boxplot: `${boxNumCol || 'boxplot'}-boxplot`,
      bar: `${barCatCol || 'bar'}-bar-chart`,
      scatter: `${scatterX || 'x'}-vs-${scatterY || 'y'}-scatter`,
      timeseries: `${tsDateCol || 'time'}-timeseries`,
    };
    const baseName = `${dataset.metadata.name}-${labelMap[chartKind]}`;
    setIsExportingChart(true);
    try {
      const filename =
        format === 'svg'
          ? exportChartSvg(svg, baseName)
          : await exportChartPng(svg, baseName, 3);
      onNotify?.('success', `Exported ${filename}`);
    } catch (err) {
      onNotify?.('error', err instanceof Error ? err.message : 'Chart export failed.');
    } finally {
      setIsExportingChart(false);
    }
  };

  const handleExportHeatmap = async (format: 'png' | 'svg') => {
    if (activeCorrelationMatrix.columns.length < 2) {
      onNotify?.('error', 'Need at least 2 numeric columns to export correlation heatmap.');
      return;
    }
    const svg = renderCorrelationMatrixSvg(
      activeCorrelationMatrix,
      `Pearson Correlation — ${dataset.metadata.name}`,
    );
    const baseName = `${dataset.metadata.name}-correlation-heatmap`;
    setIsExportingChart(true);
    try {
      const filename =
        format === 'svg'
          ? exportChartSvg(svg, baseName)
          : await exportChartPng(svg, baseName, 3);
      onNotify?.('success', `Exported ${filename}`);
    } catch (err) {
      onNotify?.('error', err instanceof Error ? err.message : 'Heatmap export failed.');
    } finally {
      setIsExportingChart(false);
    }
  };

  const queryDisplayRows =
    queryResult && queryResult.ok ? queryResult.rows : dataset.rows;
  const queryDisplayCols =
    queryResult && queryResult.ok ? queryResult.columns : allColNames;
  const queryTotalPages = Math.max(1, Math.ceil(queryDisplayRows.length / QUERY_PAGE_SIZE));
  const safeQueryPage = Math.min(queryPage, queryTotalPages);
  const querySlice = queryDisplayRows.slice(
    (safeQueryPage - 1) * QUERY_PAGE_SIZE,
    safeQueryPage * QUERY_PAGE_SIZE,
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Sub-Navigation Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5 sm:px-5">
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold tracking-tight text-slate-900">
            EDA Studio · {dataset.metadata.name}
          </h1>
          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
            {profile.rowCount.toLocaleString()} rows × {profile.columnCount} cols ·{' '}
            {formatBytes(profile.memoryBytes)} est.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          <button
            type="button"
            id="eda-subtab-overview"
            onClick={() => setSubTab('overview')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'overview'
                ? 'bg-white text-teal-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Overview &amp; Quality
          </button>
          <button
            type="button"
            id="eda-subtab-visuals"
            onClick={() => setSubTab('visuals')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'visuals'
                ? 'bg-white text-teal-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5" />
            Visual Explorer
          </button>
          <button
            type="button"
            id="eda-subtab-correlation"
            onClick={() => setSubTab('correlation')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              subTab === 'correlation'
                ? 'bg-white text-teal-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            Correlation &amp; Query
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {subTab === 'overview' && (
          <div className="space-y-4">
            {/* KPI Cards */}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Total Rows</span>
                  <Rows3 className="h-4 w-4 text-teal-700" />
                </div>
                <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {profile.rowCount.toLocaleString()}
                </p>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {profile.completeRowCount.toLocaleString()} complete rows (no nulls)
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Columns</span>
                  <Columns3 className="h-4 w-4 text-teal-700" />
                </div>
                <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {profile.columnCount}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  {numericCols.length} num · {catCols.length} cat/bool · {dateCols.length} date
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Missing Cells</span>
                  <AlertTriangle
                    className={`h-4 w-4 ${profile.missingCellPct > 0 ? 'text-amber-600' : 'text-emerald-600'}`}
                  />
                </div>
                <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {profile.missingCellPct.toFixed(1)}%
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  {profile.missingCells.toLocaleString()} / {profile.totalCells.toLocaleString()} cells
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Duplicate Rows</span>
                  <Copy
                    className={`h-4 w-4 ${profile.duplicateRowCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}
                  />
                </div>
                <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {profile.duplicateRowCount.toLocaleString()}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {profile.duplicateRowCount === 0
                    ? 'All rows are unique'
                    : 'Exact duplicate records detected'}
                </p>
              </div>
            </div>

            {/* Data Cleaning Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Column Health &amp; Cleaning</span>{' '}
                — cleaning actions recompute schema metrics and persist directly to IndexedDB.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canUndo && (
                  <button
                    type="button"
                    id="eda-undo-clean-btn"
                    disabled={isCleaning}
                    onClick={() => void runAction(onUndoLastClean)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    Undo last clean
                  </button>
                )}
                <button
                  type="button"
                  id="eda-drop-duplicates-btn"
                  disabled={isCleaning || profile.duplicateRowCount === 0}
                  onClick={() => void runAction(onDropDuplicates)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800 transition hover:bg-rose-100 disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Drop Duplicates ({profile.duplicateRowCount.toLocaleString()})
                </button>
              </div>
            </div>

            {/* Column Health & Statistical Profile Table */}
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                      <th className="px-3.5 py-3">Column / Type</th>
                      <th className="px-3 py-3 text-right">Non-Null</th>
                      <th className="px-3 py-3 text-right">Missing</th>
                      <th className="px-3 py-3 text-right">Unique</th>
                      <th className="px-3 py-3">Distribution / Summary Statistics</th>
                      <th className="px-3.5 py-3 text-right">Cleaning Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {profile.columns.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-10 text-center text-sm text-slate-500">
                          No columns available to profile.
                        </td>
                      </tr>
                    ) : (
                      profile.columns.map((col) => {
                        const isConfirming = confirmDropCol === col.name;
                        const canFillMean = col.type === 'numeric' && col.nullCount > 0 && col.numeric !== null;
                        const canFillMedian = canFillMean;
                        const canFillMode = col.nullCount > 0 && !isNullishCell(col.modeValue);
                        const canDropCol = profile.columnCount > 1;

                        return (
                          <tr key={col.name} className="align-top transition-colors hover:bg-slate-50/70">
                            <td className="min-w-[170px] px-3.5 py-3">
                              <div className="font-mono text-xs font-semibold text-slate-900">
                                {col.name}
                              </div>
                              <div className="mt-1 flex items-center gap-1.5">
                                <ColumnTypeBadge type={col.type} overridden={col.isOverridden} compact />
                                {col.mixedTypeCount > 0 && (
                                  <span
                                    title={`${col.mixedTypeCount} mixed-type values`}
                                    className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[9px] font-medium text-amber-800"
                                  >
                                    {col.mixedTypeCount} mixed
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="px-3 py-3 text-right font-mono text-[11px] text-slate-700 tabular-nums">
                              {col.nonNullCount.toLocaleString()}
                            </td>

                            <td className="min-w-[92px] px-3 py-3 text-right font-mono text-[11px] tabular-nums">
                              <span
                                className={
                                  col.nullCount > 0
                                    ? 'font-semibold text-amber-700'
                                    : 'text-slate-400'
                                }
                              >
                                {col.nullCount.toLocaleString()}
                              </span>
                              <div className="text-[10px] text-slate-400">{col.nullPct}%</div>
                              <div className="mt-1 ml-auto h-1 w-14 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full ${col.nullPct >= 25 ? 'bg-amber-500' : 'bg-teal-600'}`}
                                  style={{ width: `${Math.max(0, 100 - col.nullPct)}%` }}
                                />
                              </div>
                            </td>

                            <td className="px-3 py-3 text-right font-mono text-[11px] text-slate-700 tabular-nums">
                              {col.uniqueCount.toLocaleString()}
                              <div className="text-[10px] text-slate-400">{col.uniquePct}%</div>
                            </td>

                            <td className="min-w-[300px] px-3 py-3">
                              {col.numeric ? (
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums sm:grid-cols-4">
                                  <div>
                                    <span className="text-slate-400">mean </span>
                                    <span className="font-medium text-slate-900">
                                      {formatNumber(col.numeric.mean)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400">med </span>
                                    <span className="font-medium text-slate-900">
                                      {formatNumber(col.numeric.median)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400">std </span>
                                    <span className="text-slate-800">
                                      {formatNumber(col.numeric.stdDev)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400">skew </span>
                                    <span
                                      className={
                                        col.numeric.skewness !== null &&
                                        Math.abs(col.numeric.skewness) >= 1
                                          ? 'font-medium text-amber-700'
                                          : 'text-slate-800'
                                      }
                                    >
                                      {col.numeric.skewness === null
                                        ? '—'
                                        : col.numeric.skewness.toFixed(2)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400">min </span>
                                    <span className="text-slate-700">
                                      {formatNumber(col.numeric.min)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400">Q1 </span>
                                    <span className="text-slate-700">
                                      {formatNumber(col.numeric.q1)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400">Q3 </span>
                                    <span className="text-slate-700">
                                      {formatNumber(col.numeric.q3)}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-400">max </span>
                                    <span className="text-slate-700">
                                      {formatNumber(col.numeric.max)}
                                    </span>
                                  </div>
                                </div>
                              ) : col.type === 'date' ? (
                                <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                                  {col.minDate && col.maxDate
                                    ? `${col.minDate}  →  ${col.maxDate}`
                                    : 'No valid dates parsed'}
                                </div>
                              ) : col.topValues.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {col.topValues.map((item) => (
                                    <span
                                      key={item.value}
                                      title={`${item.count} rows (${item.pct}%)`}
                                      className="inline-flex max-w-[180px] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px]"
                                    >
                                      <span className="truncate font-medium text-slate-800">
                                        {item.value}
                                      </span>
                                      <span className="shrink-0 font-mono text-slate-400 tabular-nums">
                                        {item.pct}%
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="font-mono text-[11px] text-slate-300 italic">
                                  empty column
                                </span>
                              )}
                            </td>

                            <td className="min-w-[190px] px-3.5 py-3 text-right">
                              {isConfirming ? (
                                <div className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1">
                                  <span className="text-[10px] font-medium text-rose-800">
                                    Drop?
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDropCol(null)}
                                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-white"
                                  >
                                    No
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isCleaning}
                                    onClick={() => {
                                      setConfirmDropCol(null);
                                      void runAction(() => onDropColumn(col.name));
                                    }}
                                    className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-rose-700"
                                  >
                                    Yes
                                  </button>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center justify-end gap-1">
                                  {col.type === 'numeric' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={!canFillMean || isCleaning}
                                        title="Fill missing values with column mean"
                                        onClick={() =>
                                          void runAction(() => onFillMissing(col.name, 'mean'))
                                        }
                                        className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-35"
                                      >
                                        Fill Mean
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!canFillMedian || isCleaning}
                                        title="Fill missing values with column median"
                                        onClick={() =>
                                          void runAction(() => onFillMissing(col.name, 'median'))
                                        }
                                        className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-35"
                                      >
                                        Fill Med
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    disabled={!canFillMode || isCleaning}
                                    title="Fill missing values with most frequent value (mode)"
                                    onClick={() =>
                                      void runAction(() => onFillMissing(col.name, 'mode'))
                                    }
                                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-35"
                                  >
                                    Fill Mode
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!canDropCol || isCleaning}
                                    title={
                                      canDropCol
                                        ? `Drop column "${col.name}"`
                                        : 'Cannot drop the last column'
                                    }
                                    onClick={() => setConfirmDropCol(col.name)}
                                    className="rounded border border-slate-200 bg-white p-1 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {subTab === 'visuals' && (
          <div className="space-y-4">
            {/* Chart Type Selector & Export Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {CHART_TABS.map((ct) => {
                  const Icon = ct.icon;
                  const active = chartKind === ct.id;
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      id={`chart-kind-${ct.id}`}
                      onClick={() => setChartKind(ct.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? 'border-teal-600 bg-teal-700 text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50/50'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {ct.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  id="export-chart-png-btn"
                  disabled={isExportingChart || dataset.rows.length === 0}
                  onClick={() => void handleExportActiveChart('png')}
                  title="Export active chart as high-resolution PNG (3x)"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-900 disabled:opacity-40"
                >
                  <Download className="h-3 w-3 text-teal-700" />
                  PNG
                </button>
                <button
                  type="button"
                  id="export-chart-svg-btn"
                  disabled={isExportingChart || dataset.rows.length === 0}
                  onClick={() => void handleExportActiveChart('svg')}
                  title="Export active chart as vector SVG"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-900 disabled:opacity-40"
                >
                  <Download className="h-3 w-3 text-teal-700" />
                  SVG
                </button>
              </div>
            </div>

            {/* Chart Builder Controls & Canvas */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              {/* Contextual Controls */}
              <div className="mb-5 flex flex-wrap items-end gap-3 border-b border-slate-100 pb-4">
                {chartKind === 'histogram' && (
                  <>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Numeric Column
                      <select
                        value={histCol}
                        onChange={(e) => setHistCol(e.target.value)}
                        disabled={numericCols.length === 0}
                        className="min-w-[180px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        {numericCols.length === 0 && <option value="">No numeric columns</option>}
                        {numericCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Bins: <span className="font-mono text-slate-900">{histBins}</span>
                      <input
                        type="range"
                        min={5}
                        max={40}
                        value={histBins}
                        onChange={(e) => setHistBins(Number(e.target.value))}
                        className="w-36 accent-teal-700"
                      />
                    </label>
                  </>
                )}

                {chartKind === 'boxplot' && (
                  <>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Numeric Column
                      <select
                        value={boxNumCol}
                        onChange={(e) => setBoxNumCol(e.target.value)}
                        disabled={numericCols.length === 0}
                        className="min-w-[180px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        {numericCols.length === 0 && <option value="">No numeric columns</option>}
                        {numericCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Group By (Optional)
                      <select
                        value={boxGroupCol}
                        onChange={(e) => setBoxGroupCol(e.target.value)}
                        className="min-w-[180px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        <option value="">None (single distribution)</option>
                        {catCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}

                {chartKind === 'bar' && (
                  <>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Category Column
                      <select
                        value={barCatCol}
                        onChange={(e) => setBarCatCol(e.target.value)}
                        className="min-w-[160px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        {allColNames.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Aggregation
                      <select
                        value={barAgg}
                        onChange={(e) => setBarAgg(e.target.value as BarAggregation)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        <option value="count">Count</option>
                        <option value="sum" disabled={numericCols.length === 0}>
                          Sum
                        </option>
                        <option value="mean" disabled={numericCols.length === 0}>
                          Mean
                        </option>
                        <option value="median" disabled={numericCols.length === 0}>
                          Median
                        </option>
                      </select>
                    </label>
                    {barAgg !== 'count' && (
                      <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                        Metric Column
                        <select
                          value={barValCol}
                          onChange={(e) => setBarValCol(e.target.value)}
                          className="min-w-[150px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                        >
                          {numericCols.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Top N
                      <select
                        value={barTopN}
                        onChange={(e) => setBarTopN(Number(e.target.value))}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        {[5, 10, 15, 25].map((n) => (
                          <option key={n} value={n}>
                            Top {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1.5 pb-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={barIncludeNulls}
                        onChange={(e) => setBarIncludeNulls(e.target.checked)}
                        className="rounded border-slate-300 accent-teal-700"
                      />
                      Include nulls
                    </label>
                  </>
                )}

                {chartKind === 'scatter' && (
                  <>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      X Axis (Numeric)
                      <select
                        value={scatterX}
                        onChange={(e) => setScatterX(e.target.value)}
                        disabled={numericCols.length === 0}
                        className="min-w-[155px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        {numericCols.length === 0 && <option value="">No numeric columns</option>}
                        {numericCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Y Axis (Numeric)
                      <select
                        value={scatterY}
                        onChange={(e) => setScatterY(e.target.value)}
                        disabled={numericCols.length === 0}
                        className="min-w-[155px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        {numericCols.length === 0 && <option value="">No numeric columns</option>}
                        {numericCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Color Group (Optional)
                      <select
                        value={scatterColor}
                        onChange={(e) => setScatterColor(e.target.value)}
                        className="min-w-[155px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        <option value="">None</option>
                        {catCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1.5 pb-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={showTrendline}
                        onChange={(e) => setShowTrendline(e.target.checked)}
                        className="rounded border-slate-300 accent-teal-700"
                      />
                      Show trendline
                    </label>
                  </>
                )}

                {chartKind === 'timeseries' && (
                  <>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Date Column
                      <select
                        value={tsDateCol}
                        onChange={(e) => setTsDateCol(e.target.value)}
                        disabled={dateCols.length === 0}
                        className="min-w-[155px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        {dateCols.length === 0 && <option value="">No date columns</option>}
                        {dateCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Bucket
                      <select
                        value={tsBucket}
                        onChange={(e) => setTsBucket(e.target.value as TimeBucket)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        <option value="raw">Raw</option>
                        <option value="day">Daily</option>
                        <option value="week">Weekly</option>
                        <option value="month">Monthly</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Metric Aggregation
                      <select
                        value={tsAgg}
                        onChange={(e) => setTsAgg(e.target.value as TimeAggregation)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        <option value="mean" disabled={numericCols.length === 0}>
                          Mean
                        </option>
                        <option value="sum" disabled={numericCols.length === 0}>
                          Sum
                        </option>
                        <option value="count">Row Count</option>
                      </select>
                    </label>
                    {tsAgg !== 'count' && numericCols.length > 0 && (
                      <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                        Value Column
                        <select
                          value={tsValCol}
                          onChange={(e) => setTsValCol(e.target.value)}
                          className="min-w-[145px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                        >
                          {numericCols.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      Series Split (Optional)
                      <select
                        value={tsGroupCol}
                        onChange={(e) => setTsGroupCol(e.target.value)}
                        className="min-w-[145px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-400 focus:bg-white focus:outline-none"
                      >
                        <option value="">None (single line)</option>
                        {catCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </div>

              {/* Active Chart */}
              <div ref={chartContainerRef}>
              {dataset.rows.length === 0 ? (
                <ChartEmptyState
                  title="Dataset contains 0 rows"
                  description="Import a dataset with data rows to render interactive visualizations."
                />
              ) : chartKind === 'histogram' ? (
                histCol ? (
                  <HistogramChart rows={dataset.rows} columnName={histCol} bins={histBins} />
                ) : (
                  <ChartEmptyState
                    title="No numeric columns detected"
                    description="Override a column type to Numeric in the Schema & Types tab to plot a histogram."
                  />
                )
              ) : chartKind === 'boxplot' ? (
                boxNumCol ? (
                  <BoxPlotChart
                    rows={dataset.rows}
                    numericColumn={boxNumCol}
                    groupColumn={boxGroupCol || null}
                  />
                ) : (
                  <ChartEmptyState
                    title="No numeric columns detected"
                    description="Box plots require at least one numeric column."
                  />
                )
              ) : chartKind === 'bar' ? (
                barCatCol ? (
                  <CategoryBarChart
                    rows={dataset.rows}
                    categoryColumn={barCatCol}
                    valueColumn={barAgg === 'count' ? null : barValCol || null}
                    aggregation={barAgg}
                    topN={barTopN}
                    includeNulls={barIncludeNulls}
                  />
                ) : (
                  <ChartEmptyState
                    title="No columns available"
                    description="Add or import a dataset with at least one column."
                  />
                )
              ) : chartKind === 'scatter' ? (
                scatterX && scatterY ? (
                  <ScatterPlotChart
                    rows={dataset.rows}
                    xColumn={scatterX}
                    yColumn={scatterY}
                    colorColumn={scatterColor || null}
                    showTrendline={showTrendline}
                  />
                ) : (
                  <ChartEmptyState
                    title="No numeric columns available"
                    description="Scatter plots require numeric X and Y columns."
                  />
                )
              ) : tsDateCol ? (
                <TimeSeriesChart
                  rows={dataset.rows}
                  dateColumn={tsDateCol}
                  valueColumn={tsAgg === 'count' ? null : tsValCol || null}
                  groupColumn={tsGroupCol || null}
                  bucket={tsBucket}
                  aggregation={tsAgg}
                />
              ) : (
                <ChartEmptyState
                  title="No date/timestamp columns detected"
                  description="Override a column type to Date / Time in the Schema & Types tab to plot a time-series chart."
                />
              )}
              </div>
            </div>
          </div>
        )}

        {subTab === 'correlation' && (
          <div className="space-y-5">
            {/* Correlation Heatmap Card */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Correlation Matrix
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pairwise Pearson correlation across all numeric columns.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {queryResult && queryResult.ok && !queryResult.isAggregated && queryText.trim() && (
                    <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setCorrScope('full')}
                        className={`rounded-md px-2.5 py-1 font-medium transition ${
                          corrScope === 'full'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Full ({dataset.rows.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCorrScope('filtered')}
                        className={`rounded-md px-2.5 py-1 font-medium transition ${
                          corrScope === 'filtered'
                            ? 'bg-white text-teal-900 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        Query Slice ({queryResult.rows.length})
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={isExportingChart || activeCorrelationMatrix.columns.length < 2}
                    onClick={() => void handleExportHeatmap('png')}
                    title="Export correlation heatmap as PNG"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-300 hover:bg-teal-50/60 disabled:opacity-40"
                  >
                    <Download className="h-3 w-3 text-teal-700" />
                    PNG
                  </button>
                  <button
                    type="button"
                    disabled={isExportingChart || activeCorrelationMatrix.columns.length < 2}
                    onClick={() => void handleExportHeatmap('svg')}
                    title="Export correlation heatmap as SVG"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-teal-300 hover:bg-teal-50/60 disabled:opacity-40"
                  >
                    <Download className="h-3 w-3 text-teal-700" />
                    SVG
                  </button>
                </div>
              </div>

              <CorrelationHeatmap
                matrix={activeCorrelationMatrix}
                onSelectPair={handleHeatmapPairSelect}
              />
            </section>

            {/* Client-Side SQL / Filter Query Bar */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SearchCode className="h-4 w-4 text-teal-700" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    SQL &amp; Filter Query
                  </h2>
                </div>
                <span className="font-mono text-[10px] text-slate-400">
                  Ctrl / Cmd + Enter to run · table name: data
                </span>
              </div>

              <div className="space-y-2.5">
                <textarea
                  id="sql-query-input"
                  rows={3}
                  value={queryText}
                  onChange={(e) => setQueryText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      handleRunQuery();
                    }
                  }}
                  placeholder={`e.g. SELECT * FROM data WHERE ${numericCols[0] ?? 'col'} > 100 ORDER BY ${numericCols[0] ?? 'col'} DESC LIMIT 25`}
                  className="w-full resize-y rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-100 focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-slate-400" />
                    {sampleQueries.map((sq) => (
                      <button
                        key={sq.label}
                        type="button"
                        onClick={() => handleRunQuery(sq.query)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                      >
                        {sq.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    {queryText && (
                      <button
                        type="button"
                        onClick={() => {
                          setQueryText('');
                          setQueryResult(null);
                          setCorrScope('full');
                          setQueryPage(1);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      id="run-query-btn"
                      onClick={() => handleRunQuery()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-teal-800"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Run Query
                    </button>
                  </div>
                </div>
              </div>

              {/* Query Error Callout */}
              {queryResult && !queryResult.ok && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <p className="font-medium">{queryResult.error}</p>
                    {queryResult.hint && (
                      <p className="mt-0.5 text-rose-700">{queryResult.hint}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Query Result Summary */}
              {queryResult && queryResult.ok && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px] text-slate-600 tabular-nums">
                  <span>
                    Showing <strong className="text-slate-900">{queryResult.rows.length.toLocaleString()}</strong> row
                    {queryResult.rows.length === 1 ? '' : 's'}
                    {queryResult.totalMatched !== queryResult.rows.length
                      ? ` of ${queryResult.totalMatched.toLocaleString()} matched`
                      : ''}
                    {queryResult.isAggregated ? ' (aggregated)' : ''}
                  </span>
                  <span className="text-slate-400">{queryResult.executionMs.toFixed(2)} ms</span>
                </div>
              )}

              {/* Live Result Table */}
              <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
                <div className="max-h-80 overflow-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50">
                      <tr className="border-b border-slate-200">
                        <th className="w-10 border-r border-slate-200 px-2 py-2 text-right font-mono text-[10px] text-slate-400">
                          #
                        </th>
                        {queryDisplayCols.map((col) => (
                          <th
                            key={col}
                            className="border-r border-slate-200/80 px-3 py-2 font-mono text-[11px] font-semibold text-slate-700 last:border-r-0"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {querySlice.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(1, queryDisplayCols.length + 1)}
                            className="px-4 py-8 text-center text-xs text-slate-500"
                          >
                            Query returned 0 rows.
                          </td>
                        </tr>
                      ) : (
                        querySlice.map((row, ri) => (
                          <tr key={ri} className="hover:bg-teal-50/30">
                            <td className="border-r border-slate-100 bg-slate-50/60 px-2 py-1.5 text-right font-mono text-[10px] text-slate-400 tabular-nums">
                              {(safeQueryPage - 1) * QUERY_PAGE_SIZE + ri + 1}
                            </td>
                            {queryDisplayCols.map((col) => {
                              const val = row[col] ?? null;
                              return (
                                <td
                                  key={col}
                                  className="max-w-[240px] truncate border-r border-slate-100/80 px-3 py-1.5 font-mono text-[11px] text-slate-800 last:border-r-0"
                                >
                                  {isNullishCell(val) ? (
                                    <span className="text-[10px] text-slate-300 italic">null</span>
                                  ) : typeof val === 'number' ? (
                                    formatNumber(val)
                                  ) : (
                                    String(val)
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

                {queryTotalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/70 px-3 py-1.5 font-mono text-[11px] text-slate-600 tabular-nums">
                    <span>
                      Page {safeQueryPage} / {queryTotalPages}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={safeQueryPage <= 1}
                        onClick={() => setQueryPage((p) => Math.max(1, p - 1))}
                        aria-label="Previous query page"
                        className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={safeQueryPage >= queryTotalPages}
                        onClick={() => setQueryPage((p) => Math.min(queryTotalPages, p + 1))}
                        aria-label="Next query page"
                        className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
