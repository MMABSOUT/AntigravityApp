import { useMemo, useState } from 'react';
import type { DataRow } from '../../types/dataset';
import { formatNumber, parseNumericValue } from '../../engine/formatters';
import { computeNumericStats } from '../../engine/profiler';
import { ChartEmptyState, formatAxisTick, niceTicks, useContainerWidth } from './chartUtils';

interface HistogramChartProps {
  rows: DataRow[];
  columnName: string;
  bins: number;
}

interface Bin {
  x0: number;
  x1: number;
  count: number;
}

export function HistogramChart({ rows, columnName, bins }: HistogramChartProps) {
  const [containerRef, width] = useContainerWidth(720);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const computed = useMemo(() => {
    const values: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      const v = parseNumericValue(rows[i][columnName] ?? null);
      if (v !== null) values.push(v);
    }
    const stats = computeNumericStats(values);
    if (!stats) return null;

    if (stats.min === stats.max) {
      return {
        stats,
        isConstant: true,
        bins: [{ x0: stats.min, x1: stats.max, count: values.length }] as Bin[],
        maxCount: values.length,
      };
    }

    const binCount = Math.max(2, Math.min(40, bins));
    const span = stats.max - stats.min;
    const step = span / binCount;
    const hist: Bin[] = Array.from({ length: binCount }, (_, i) => ({
      x0: stats.min + i * step,
      x1: i === binCount - 1 ? stats.max : stats.min + (i + 1) * step,
      count: 0,
    }));

    for (let i = 0; i < values.length; i++) {
      const idx = Math.min(binCount - 1, Math.floor((values[i] - stats.min) / step));
      hist[idx].count++;
    }

    const maxCount = hist.reduce((m, b) => Math.max(m, b.count), 0);
    return { stats, isConstant: false, bins: hist, maxCount };
  }, [rows, columnName, bins]);

  if (!computed) {
    return (
      <ChartEmptyState
        title={`No numeric data in "${columnName}"`}
        description="Select a numeric column containing valid values to render a frequency distribution histogram."
      />
    );
  }

  const height = 310;
  const margin = { top: 24, right: 24, bottom: 44, left: 54 };
  const innerW = Math.max(120, width - margin.left - margin.right);
  const innerH = height - margin.top - margin.bottom;

  const yTicks = niceTicks(0, computed.maxCount, 5);
  const yMax = Math.max(1, yTicks[yTicks.length - 1]);

  const xMin = computed.stats.min;
  const xMax = computed.stats.max;
  const xSpan = xMax - xMin || 1;
  const xTicks = computed.isConstant ? [xMin] : niceTicks(xMin, xMax, 6);

  const scaleX = (v: number) =>
    computed.isConstant ? innerW / 2 : ((v - xMin) / xSpan) * innerW;
  const scaleY = (v: number) => innerH - (v / yMax) * innerH;

  const hovered = hoveredIdx !== null ? computed.bins[hoveredIdx] : null;
  const meanX = scaleX(computed.stats.mean);
  const medianX = scaleX(computed.stats.median);

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-teal-700" />
            Mean:{' '}
            <span className="font-mono font-medium text-slate-800 tabular-nums">
              {formatNumber(computed.stats.mean)}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-600" />
            Median:{' '}
            <span className="font-mono font-medium text-slate-800 tabular-nums">
              {formatNumber(computed.stats.median)}
            </span>
          </span>
        </div>
        <span className="font-mono tabular-nums">
          n = {computed.stats.numericCount.toLocaleString()}
          {computed.isConstant ? ' · constant value' : ''}
        </span>
      </div>

      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible select-none"
        role="img"
        aria-label={`Histogram of ${columnName}`}
      >
        <g transform={`translate(${margin.left}, ${margin.top})`}>
          {/* Horizontal Grid */}
          {yTicks.map((tick) => {
            const y = scaleY(tick);
            if (y < -2 || y > innerH + 2) return null;
            return (
              <g key={tick}>
                <line
                  x1={0}
                  x2={innerW}
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                />
                <text
                  x={-8}
                  y={y}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-slate-400 font-mono text-[10px]"
                >
                  {formatAxisTick(tick)}
                </text>
              </g>
            );
          })}

          {/* Bars */}
          {computed.bins.map((bin, idx) => {
            const barX = computed.isConstant ? innerW / 2 - 28 : scaleX(bin.x0) + 1;
            const barW = computed.isConstant
              ? 56
              : Math.max(1, scaleX(bin.x1) - scaleX(bin.x0) - 2);
            const barY = scaleY(bin.count);
            const barH = Math.max(0, innerH - barY);
            const isHovered = hoveredIdx === idx;
            return (
              <rect
                key={idx}
                x={barX}
                y={barY}
                width={barW}
                height={barH}
                rx={2}
                fill={isHovered ? '#115e59' : '#0f766e'}
                fillOpacity={isHovered ? 0.96 : 0.78}
                className="transition-colors"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            );
          })}

          {/* Mean & Median reference lines */}
          {!computed.isConstant && (
            <>
              <line
                x1={meanX}
                x2={meanX}
                y1={0}
                y2={innerH}
                stroke="#0f766e"
                strokeWidth={1.5}
                pointerEvents="none"
              />
              <line
                x1={medianX}
                x2={medianX}
                y1={0}
                y2={innerH}
                stroke="#d97706"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                pointerEvents="none"
              />
            </>
          )}

          {/* X Axis */}
          <line x1={0} x2={innerW} y1={innerH} y2={innerH} stroke="#cbd5e1" />
          {xTicks.map((tick) => {
            const x = scaleX(tick);
            if (x < -4 || x > innerW + 4) return null;
            return (
              <g key={tick} transform={`translate(${x}, ${innerH})`}>
                <line y2={5} stroke="#cbd5e1" />
                <text
                  y={17}
                  textAnchor="middle"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {formatAxisTick(tick)}
                </text>
              </g>
            );
          })}

          <text
            x={innerW / 2}
            y={innerH + 36}
            textAnchor="middle"
            className="fill-slate-600 text-[11px] font-medium"
          >
            {columnName}
          </text>
        </g>
      </svg>

      {/* Hover Tooltip */}
      {hovered && (
        <div className="pointer-events-none absolute top-9 right-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] shadow-md backdrop-blur-xs">
          <p className="font-mono font-semibold text-slate-900">
            {computed.isConstant
              ? `Value = ${formatNumber(hovered.x0)}`
              : `[${formatNumber(hovered.x0)}, ${formatNumber(hovered.x1)})`}
          </p>
          <p className="mt-0.5 font-mono text-slate-600 tabular-nums">
            Count: <span className="font-semibold text-teal-800">{hovered.count}</span> (
            {((hovered.count / computed.stats.numericCount) * 100).toFixed(1)}%)
          </p>
        </div>
      )}
    </div>
  );
}
