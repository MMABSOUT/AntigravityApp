import { useMemo, useState } from 'react';
import type { DataRow } from '../../types/dataset';
import { formatNumber, isNullishCell, parseNumericValue } from '../../engine/formatters';
import {
  ChartEmptyState,
  computeLinearRegression,
  formatAxisTick,
  niceTicks,
  SERIES_PALETTE,
  truncateLabel,
  useContainerWidth,
} from './chartUtils';

interface ScatterPlotChartProps {
  rows: DataRow[];
  xColumn: string;
  yColumn: string;
  colorColumn: string | null;
  showTrendline: boolean;
}

interface ScatterPoint {
  x: number;
  y: number;
  group: string;
  color: string;
}

const MAX_RENDERED_POINTS = 2500;

export function ScatterPlotChart({
  rows,
  xColumn,
  yColumn,
  colorColumn,
  showTrendline,
}: ScatterPlotChartProps) {
  const [containerRef, width] = useContainerWidth(720);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const computed = useMemo(() => {
    const allPoints: Array<{ x: number; y: number; group: string }> = [];
    const groupCounts = new Map<string, number>();

    for (let i = 0; i < rows.length; i++) {
      const x = parseNumericValue(rows[i][xColumn] ?? null);
      const y = parseNumericValue(rows[i][yColumn] ?? null);
      if (x === null || y === null) continue;
      const rawGroup = colorColumn ? rows[i][colorColumn] ?? null : null;
      const group = colorColumn ? (isNullishCell(rawGroup) ? '(null)' : String(rawGroup)) : 'All';
      allPoints.push({ x, y, group });
      if (colorColumn) {
        groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
      }
    }

    if (allPoints.length < 2) return null;

    // Assign colors to top 7 groups, bucket remaining as "Other"
    const topGroups = Array.from(groupCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7)
      .map(([name]) => name);
    const colorMap = new Map<string, string>();
    topGroups.forEach((name, idx) => {
      colorMap.set(name, SERIES_PALETTE[idx % SERIES_PALETTE.length]);
    });

    const regression = computeLinearRegression(allPoints);

    let xMin = Infinity;
    let xMax = -Infinity;
    let yMin = Infinity;
    let yMax = -Infinity;
    for (let i = 0; i < allPoints.length; i++) {
      const p = allPoints[i];
      if (p.x < xMin) xMin = p.x;
      if (p.x > xMax) xMax = p.x;
      if (p.y < yMin) yMin = p.y;
      if (p.y > yMax) yMax = p.y;
    }

    // Even-stride downsample if dataset is huge while keeping regression computed on all points
    const stride = allPoints.length > MAX_RENDERED_POINTS ? Math.ceil(allPoints.length / MAX_RENDERED_POINTS) : 1;
    const rendered: ScatterPoint[] = [];
    for (let i = 0; i < allPoints.length; i += stride) {
      const p = allPoints[i];
      const normalizedGroup = colorColumn
        ? colorMap.has(p.group)
          ? p.group
          : 'Other'
        : 'All';
      const color = colorColumn
        ? colorMap.get(normalizedGroup) ?? '#94a3b8'
        : SERIES_PALETTE[0];
      rendered.push({ x: p.x, y: p.y, group: p.group, color });
    }

    const legend = colorColumn
      ? [
          ...topGroups.map((name) => ({ name, color: colorMap.get(name) ?? SERIES_PALETTE[0] })),
          ...(groupCounts.size > 7 ? [{ name: 'Other', color: '#94a3b8' }] : []),
        ]
      : [];

    return {
      points: rendered,
      totalCount: allPoints.length,
      isDownsampled: stride > 1,
      xMin,
      xMax,
      yMin,
      yMax,
      regression,
      legend,
    };
  }, [rows, xColumn, yColumn, colorColumn]);

  if (!computed) {
    return (
      <ChartEmptyState
        title="Insufficient paired numeric values"
        description={`Select two numeric columns with at least 2 complete (X, Y) pairs to render a scatter plot.`}
      />
    );
  }

  const height = 340;
  const margin = { top: 20, right: 24, bottom: 46, left: 58 };
  const innerW = Math.max(120, width - margin.left - margin.right);
  const innerH = height - margin.top - margin.bottom;

  const xPad = computed.xMax === computed.xMin ? Math.abs(computed.xMin) * 0.1 || 1 : (computed.xMax - computed.xMin) * 0.05;
  const yPad = computed.yMax === computed.yMin ? Math.abs(computed.yMin) * 0.1 || 1 : (computed.yMax - computed.yMin) * 0.06;
  const xMin = computed.xMin - xPad;
  const xMax = computed.xMax + xPad;
  const yMin = computed.yMin - yPad;
  const yMax = computed.yMax + yPad;

  const scaleX = (v: number) => ((v - xMin) / (xMax - xMin || 1)) * innerW;
  const scaleY = (v: number) => innerH - ((v - yMin) / (yMax - yMin || 1)) * innerH;

  const xTicks = niceTicks(xMin, xMax, 6);
  const yTicks = niceTicks(yMin, yMax, 5);
  const hovered = hoveredIdx !== null ? computed.points[hoveredIdx] : null;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          {showTrendline && computed.regression && (
            <span className="inline-flex items-center gap-1.5 rounded border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-[10px] text-teal-900">
              y = {formatNumber(computed.regression.slope)}x{' '}
              {computed.regression.intercept >= 0 ? '+' : '−'}{' '}
              {formatNumber(Math.abs(computed.regression.intercept))} · R² ={' '}
              {computed.regression.rSquared.toFixed(3)} · r = {computed.regression.r.toFixed(3)}
            </span>
          )}
          <span className="font-mono tabular-nums">
            n = {computed.totalCount.toLocaleString()} pairs
            {computed.isDownsampled ? ` (showing ${computed.points.length.toLocaleString()})` : ''}
          </span>
        </div>

        {computed.legend.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5">
            {computed.legend.map((item) => (
              <span key={item.name} className="inline-flex items-center gap-1 text-[10px] text-slate-600">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                {truncateLabel(item.name, 14)}
              </span>
            ))}
          </div>
        )}
      </div>

      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible select-none"
        role="img"
        aria-label={`Scatter plot of ${yColumn} versus ${xColumn}`}
      >
        <g transform={`translate(${margin.left}, ${margin.top})`}>
          {/* Grid */}
          {yTicks.map((tick) => {
            const y = scaleY(tick);
            if (y < -2 || y > innerH + 2) return null;
            return (
              <g key={`y-${tick}`}>
                <line x1={0} x2={innerW} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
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
          {xTicks.map((tick) => {
            const x = scaleX(tick);
            if (x < -2 || x > innerW + 2) return null;
            return (
              <g key={`x-${tick}`}>
                <line x1={x} x2={x} y1={0} y2={innerH} stroke="#f1f5f9" />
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

          {/* Axes */}
          <line x1={0} x2={innerW} y1={innerH} y2={innerH} stroke="#cbd5e1" />
          <line x1={0} x2={0} y1={0} y2={innerH} stroke="#cbd5e1" />

          {/* OLS Trendline */}
          {showTrendline && computed.regression && (
            <line
              x1={scaleX(computed.xMin)}
              y1={scaleY(computed.regression.slope * computed.xMin + computed.regression.intercept)}
              x2={scaleX(computed.xMax)}
              y2={scaleY(computed.regression.slope * computed.xMax + computed.regression.intercept)}
              stroke="#0f172a"
              strokeWidth={1.75}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          )}

          {/* Points */}
          {computed.points.map((pt, idx) => {
            const isHovered = hoveredIdx === idx;
            return (
              <circle
                key={idx}
                cx={scaleX(pt.x)}
                cy={scaleY(pt.y)}
                r={isHovered ? 6 : 3.8}
                fill={pt.color}
                fillOpacity={isHovered ? 1 : 0.68}
                stroke={isHovered ? '#0f172a' : '#ffffff'}
                strokeWidth={isHovered ? 1.5 : 0.7}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            );
          })}

          {/* Axis Labels */}
          <text
            x={innerW / 2}
            y={innerH + 38}
            textAnchor="middle"
            className="fill-slate-600 text-[11px] font-medium"
          >
            {xColumn}
          </text>
          <text
            transform={`translate(${-44}, ${innerH / 2}) rotate(-90)`}
            textAnchor="middle"
            className="fill-slate-600 text-[11px] font-medium"
          >
            {yColumn}
          </text>
        </g>
      </svg>

      {hovered && (
        <div className="pointer-events-none absolute top-9 right-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] shadow-md backdrop-blur-xs">
          {colorColumn && (
            <p className="mb-1 inline-flex items-center gap-1.5 font-medium text-slate-900">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: hovered.color }}
              />
              {hovered.group}
            </p>
          )}
          <p className="font-mono text-[10px] text-slate-600 tabular-nums">
            {xColumn}: <span className="font-semibold text-slate-900">{formatNumber(hovered.x)}</span>
          </p>
          <p className="font-mono text-[10px] text-slate-600 tabular-nums">
            {yColumn}: <span className="font-semibold text-slate-900">{formatNumber(hovered.y)}</span>
          </p>
        </div>
      )}
    </div>
  );
}
