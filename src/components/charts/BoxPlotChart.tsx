import { useMemo, useState } from 'react';
import type { DataRow } from '../../types/dataset';
import { formatNumber, isNullishCell, parseNumericValue } from '../../engine/formatters';
import { computeNumericStats } from '../../engine/profiler';
import {
  ChartEmptyState,
  formatAxisTick,
  niceTicks,
  SERIES_PALETTE,
  truncateLabel,
  useContainerWidth,
} from './chartUtils';

interface BoxPlotChartProps {
  rows: DataRow[];
  numericColumn: string;
  groupColumn: string | null;
}

interface BoxGroup {
  label: string;
  n: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  iqr: number;
  lowerWhisker: number;
  upperWhisker: number;
  outliers: number[];
  color: string;
}

export function BoxPlotChart({ rows, numericColumn, groupColumn }: BoxPlotChartProps) {
  const [containerRef, width] = useContainerWidth(720);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const computed = useMemo(() => {
    const bucketMap = new Map<string, number[]>();

    for (let i = 0; i < rows.length; i++) {
      const num = parseNumericValue(rows[i][numericColumn] ?? null);
      if (num === null) continue;
      let groupKey = numericColumn;
      if (groupColumn) {
        const rawGroup = rows[i][groupColumn] ?? null;
        groupKey = isNullishCell(rawGroup) ? '(null)' : String(rawGroup);
      }
      const list = bucketMap.get(groupKey);
      if (list) list.push(num);
      else bucketMap.set(groupKey, [num]);
    }

    if (bucketMap.size === 0) return null;

    // Limit to top 10 groups by count so the chart stays crisp and legible
    const sortedEntries = Array.from(bucketMap.entries())
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 10);

    const groups: BoxGroup[] = [];
    let globalMin = Infinity;
    let globalMax = -Infinity;

    sortedEntries.forEach(([label, vals], idx) => {
      const stats = computeNumericStats(vals);
      if (!stats) return;
      const lowerFence = stats.q1 - 1.5 * stats.iqr;
      const upperFence = stats.q3 + 1.5 * stats.iqr;

      let lowerWhisker = stats.q1;
      let upperWhisker = stats.q3;
      const outliers: number[] = [];

      for (const v of vals) {
        if (v < lowerFence || v > upperFence) {
          outliers.push(v);
        } else {
          if (v < lowerWhisker) lowerWhisker = v;
          if (v > upperWhisker) upperWhisker = v;
        }
      }

      if (stats.min < globalMin) globalMin = stats.min;
      if (stats.max > globalMax) globalMax = stats.max;

      groups.push({
        label,
        n: stats.numericCount,
        min: stats.min,
        q1: stats.q1,
        median: stats.median,
        q3: stats.q3,
        max: stats.max,
        mean: stats.mean,
        iqr: stats.iqr,
        lowerWhisker,
        upperWhisker,
        outliers: outliers.slice(0, 80),
        color: SERIES_PALETTE[idx % SERIES_PALETTE.length],
      });
    });

    if (groups.length === 0) return null;
    groups.sort((a, b) => b.median - a.median);

    return {
      groups,
      globalMin,
      globalMax,
      totalGroups: bucketMap.size,
      isTruncated: bucketMap.size > 10,
    };
  }, [rows, numericColumn, groupColumn]);

  if (!computed) {
    return (
      <ChartEmptyState
        title={`No numeric data in "${numericColumn}"`}
        description="Choose a numeric column with valid observations to render a five-number summary box plot."
      />
    );
  }

  const rowHeight = computed.groups.length === 1 ? 84 : 46;
  const margin = { top: 22, right: 24, bottom: 42, left: groupColumn ? 132 : 24 };
  const height = Math.max(170, margin.top + margin.bottom + computed.groups.length * rowHeight);
  const innerW = Math.max(120, width - margin.left - margin.right);
  const innerH = height - margin.top - margin.bottom;

  const isConstant = computed.globalMin === computed.globalMax;
  const pad = isConstant ? Math.abs(computed.globalMin) * 0.1 || 1 : (computed.globalMax - computed.globalMin) * 0.05;
  const xMin = computed.globalMin - pad;
  const xMax = computed.globalMax + pad;
  const xSpan = xMax - xMin || 1;
  const xTicks = isConstant ? [computed.globalMin] : niceTicks(xMin, xMax, 6);
  const scaleX = (v: number) => ((v - xMin) / xSpan) * innerW;

  const hovered = hoveredIdx !== null ? computed.groups[hoveredIdx] : null;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          <span>Whiskers: 1.5 × IQR</span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rotate-45 bg-amber-600" />
            Mean
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full border border-rose-500 bg-rose-100" />
            Outlier
          </span>
        </div>
        {computed.isTruncated && (
          <span className="text-amber-700">
            Showing top 10 of {computed.totalGroups} groups
          </span>
        )}
      </div>

      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible select-none"
        role="img"
        aria-label={`Box plot of ${numericColumn}${groupColumn ? ` grouped by ${groupColumn}` : ''}`}
      >
        <g transform={`translate(${margin.left}, ${margin.top})`}>
          {/* Vertical Grid */}
          {xTicks.map((tick) => {
            const x = scaleX(tick);
            if (x < -2 || x > innerW + 2) return null;
            return (
              <g key={tick}>
                <line
                  x1={x}
                  x2={x}
                  y1={0}
                  y2={innerH}
                  stroke="#e2e8f0"
                  strokeDasharray="3 3"
                />
                <text
                  x={x}
                  y={innerH + 17}
                  textAnchor="middle"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {formatAxisTick(tick)}
                </text>
              </g>
            );
          })}

          {/* Horizontal Box Rows */}
          {computed.groups.map((g, idx) => {
            const cy = idx * rowHeight + rowHeight / 2;
            const boxH = Math.min(28, rowHeight * 0.56);
            const isHovered = hoveredIdx === idx;
            const xQ1 = scaleX(g.q1);
            const xQ3 = scaleX(g.q3);
            const xMed = scaleX(g.median);
            const xMean = scaleX(g.mean);
            const xLow = scaleX(g.lowerWhisker);
            const xHigh = scaleX(g.upperWhisker);

            return (
              <g
                key={g.label}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-default"
              >
                {/* Hover highlight band */}
                <rect
                  x={-margin.left}
                  y={idx * rowHeight}
                  width={innerW + margin.left}
                  height={rowHeight}
                  fill={isHovered ? '#f0fdfa' : 'transparent'}
                />

                {/* Group label */}
                {groupColumn && (
                  <text
                    x={-10}
                    y={cy}
                    dy="0.32em"
                    textAnchor="end"
                    className="fill-slate-700 text-[11px] font-medium"
                  >
                    {truncateLabel(g.label, 18)}
                  </text>
                )}

                {/* Whisker line */}
                <line x1={xLow} x2={xHigh} y1={cy} y2={cy} stroke={g.color} strokeWidth={1.5} />
                {/* End caps */}
                <line x1={xLow} x2={xLow} y1={cy - boxH * 0.3} y2={cy + boxH * 0.3} stroke={g.color} strokeWidth={1.5} />
                <line x1={xHigh} x2={xHigh} y1={cy - boxH * 0.3} y2={cy + boxH * 0.3} stroke={g.color} strokeWidth={1.5} />

                {/* IQR Box */}
                <rect
                  x={xQ1}
                  y={cy - boxH / 2}
                  width={Math.max(2, xQ3 - xQ1)}
                  height={boxH}
                  rx={3}
                  fill={g.color}
                  fillOpacity={isHovered ? 0.32 : 0.2}
                  stroke={g.color}
                  strokeWidth={1.6}
                />

                {/* Median bar */}
                <line
                  x1={xMed}
                  x2={xMed}
                  y1={cy - boxH / 2}
                  y2={cy + boxH / 2}
                  stroke="#0f172a"
                  strokeWidth={2.2}
                />

                {/* Mean diamond */}
                <polygon
                  points={`${xMean},${cy - 4} ${xMean + 4},${cy} ${xMean},${cy + 4} ${xMean - 4},${cy}`}
                  fill="#d97706"
                  stroke="#fff"
                  strokeWidth={0.8}
                />

                {/* Outliers */}
                {g.outliers.map((outlierVal, oi) => (
                  <circle
                    key={oi}
                    cx={scaleX(outlierVal)}
                    cy={cy}
                    r={2.8}
                    fill="#ffe4e6"
                    stroke="#e11d48"
                    strokeWidth={1}
                  />
                ))}
              </g>
            );
          })}

          <line x1={0} x2={innerW} y1={innerH} y2={innerH} stroke="#cbd5e1" />
          <text
            x={innerW / 2}
            y={innerH + 34}
            textAnchor="middle"
            className="fill-slate-600 text-[11px] font-medium"
          >
            {numericColumn}
          </text>
        </g>
      </svg>

      {hovered && (
        <div className="pointer-events-none absolute top-8 right-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] shadow-md backdrop-blur-xs">
          <p className="font-semibold text-slate-900">{hovered.label}</p>
          <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono text-[10px] text-slate-600 tabular-nums">
            <span>n: {hovered.n.toLocaleString()}</span>
            <span>Outliers: {hovered.outliers.length}</span>
            <span>Min: {formatNumber(hovered.min)}</span>
            <span>Max: {formatNumber(hovered.max)}</span>
            <span>Q1: {formatNumber(hovered.q1)}</span>
            <span>Q3: {formatNumber(hovered.q3)}</span>
            <span className="font-semibold text-slate-900">Med: {formatNumber(hovered.median)}</span>
            <span className="text-amber-700">Mean: {formatNumber(hovered.mean)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
