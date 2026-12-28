import { useMemo, useState } from 'react';
import type { DataRow } from '../../types/dataset';
import { formatNumber, isNullishCell, parseNumericValue } from '../../engine/formatters';
import { quantile } from '../../engine/profiler';
import { ChartEmptyState, formatAxisTick, truncateLabel, useContainerWidth } from './chartUtils';

export type BarAggregation = 'count' | 'sum' | 'mean' | 'median';

interface CategoryBarChartProps {
  rows: DataRow[];
  categoryColumn: string;
  valueColumn: string | null;
  aggregation: BarAggregation;
  topN: number;
  includeNulls: boolean;
}

interface BarDatum {
  label: string;
  value: number;
  count: number;
  sharePct: number;
}

export function CategoryBarChart({
  rows,
  categoryColumn,
  valueColumn,
  aggregation,
  topN,
  includeNulls,
}: CategoryBarChartProps) {
  const [containerRef, width] = useContainerWidth(720);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const effectiveAgg: BarAggregation = valueColumn ? aggregation : 'count';

  const computed = useMemo(() => {
    const groups = new Map<string, { count: number; values: number[] }>();

    for (let i = 0; i < rows.length; i++) {
      const rawCat = rows[i][categoryColumn] ?? null;
      if (isNullishCell(rawCat) && !includeNulls) continue;
      const key = isNullishCell(rawCat) ? '(null)' : String(rawCat);

      let entry = groups.get(key);
      if (!entry) {
        entry = { count: 0, values: [] };
        groups.set(key, entry);
      }
      entry.count++;

      if (effectiveAgg !== 'count' && valueColumn) {
        const num = parseNumericValue(rows[i][valueColumn] ?? null);
        if (num !== null) entry.values.push(num);
      }
    }

    if (groups.size === 0) return null;

    const allBars: BarDatum[] = [];
    let totalMetric = 0;

    for (const [label, entry] of groups.entries()) {
      let value = entry.count;
      if (effectiveAgg === 'sum') {
        if (entry.values.length === 0) continue;
        value = entry.values.reduce((a, b) => a + b, 0);
      } else if (effectiveAgg === 'mean') {
        if (entry.values.length === 0) continue;
        value = entry.values.reduce((a, b) => a + b, 0) / entry.values.length;
      } else if (effectiveAgg === 'median') {
        if (entry.values.length === 0) continue;
        const sorted = [...entry.values].sort((a, b) => a - b);
        value = quantile(sorted, 0.5);
      }
      totalMetric += Math.abs(value);
      allBars.push({ label, value, count: entry.count, sharePct: 0 });
    }

    if (allBars.length === 0) return null;

    allBars.sort((a, b) => b.value - a.value);
    const sliced = allBars.slice(0, topN).map((b) => ({
      ...b,
      sharePct: totalMetric > 0 ? (Math.abs(b.value) / totalMetric) * 100 : 0,
    }));

    const maxAbs = sliced.reduce((m, b) => Math.max(m, Math.abs(b.value)), 0);
    const minVal = sliced.reduce((m, b) => Math.min(m, b.value), 0);

    return {
      bars: sliced,
      totalCategories: allBars.length,
      maxVal: Math.max(0, ...sliced.map((b) => b.value)),
      minVal: Math.min(0, minVal),
      maxAbs,
    };
  }, [rows, categoryColumn, valueColumn, effectiveAgg, topN, includeNulls]);

  if (!computed) {
    return (
      <ChartEmptyState
        title="No categorical values to display"
        description={
          effectiveAgg !== 'count'
            ? `No valid numeric values in "${valueColumn}" for "${categoryColumn}". Try switching aggregation to Count.`
            : `All values in "${categoryColumn}" are missing or empty.`
        }
      />
    );
  }

  const rowH = 30;
  const margin = { top: 14, right: 86, bottom: 28, left: 148 };
  const height = Math.max(180, margin.top + margin.bottom + computed.bars.length * rowH);
  const innerW = Math.max(120, width - margin.left - margin.right);

  const range = computed.maxVal - computed.minVal || 1;
  const zeroX = ((0 - computed.minVal) / range) * innerW;
  const scaleX = (v: number) => ((v - computed.minVal) / range) * innerW;
  const hovered = hoveredIdx !== null ? computed.bars[hoveredIdx] : null;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
        <span>
          {effectiveAgg === 'count'
            ? `Row count by ${categoryColumn}`
            : `${effectiveAgg.toUpperCase()}(${valueColumn}) by ${categoryColumn}`}
        </span>
        <span className="font-mono tabular-nums">
          Top {computed.bars.length} of {computed.totalCategories} categories
        </span>
      </div>

      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible select-none"
        role="img"
        aria-label={`Bar chart of ${categoryColumn}`}
      >
        <g transform={`translate(${margin.left}, ${margin.top})`}>
          {/* Zero baseline */}
          <line
            x1={zeroX}
            x2={zeroX}
            y1={0}
            y2={computed.bars.length * rowH}
            stroke="#cbd5e1"
          />

          {computed.bars.map((bar, idx) => {
            const y = idx * rowH + 5;
            const barH = rowH - 10;
            const xEnd = scaleX(bar.value);
            const barX = Math.min(zeroX, xEnd);
            const barW = Math.max(2, Math.abs(xEnd - zeroX));
            const isHovered = hoveredIdx === idx;
            const isNeg = bar.value < 0;

            return (
              <g
                key={bar.label}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <rect
                  x={-margin.left}
                  y={idx * rowH}
                  width={width}
                  height={rowH}
                  fill={isHovered ? '#f0fdfa' : 'transparent'}
                />
                <text
                  x={-10}
                  y={y + barH / 2}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-slate-700 text-[11px] font-medium"
                >
                  {truncateLabel(bar.label, 20)}
                </text>
                <rect
                  x={barX}
                  y={y}
                  width={barW}
                  height={barH}
                  rx={3}
                  fill={isNeg ? (isHovered ? '#be123c' : '#e11d48') : isHovered ? '#115e59' : '#0f766e'}
                  fillOpacity={isHovered ? 0.96 : 0.82}
                />
                <text
                  x={Math.max(zeroX, xEnd) + 6}
                  y={y + barH / 2}
                  dy="0.32em"
                  className="fill-slate-700 font-mono text-[10px] tabular-nums"
                >
                  {formatAxisTick(bar.value)}
                  {effectiveAgg === 'count' ? ` (${bar.sharePct.toFixed(1)}%)` : ''}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {hovered && (
        <div className="pointer-events-none absolute top-7 right-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] shadow-md backdrop-blur-xs">
          <p className="font-semibold text-slate-900">{hovered.label}</p>
          <p className="mt-0.5 font-mono text-[10px] text-slate-600 tabular-nums">
            {effectiveAgg.toUpperCase()}:{' '}
            <span className="font-semibold text-teal-800">{formatNumber(hovered.value)}</span>
          </p>
          <p className="font-mono text-[10px] text-slate-500 tabular-nums">
            Rows: {hovered.count.toLocaleString()}
          </p>
        </div>
      )}
    </div>
  );
}
