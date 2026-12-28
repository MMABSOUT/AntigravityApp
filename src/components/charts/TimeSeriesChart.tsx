import { useMemo, useState } from 'react';
import type { DataRow } from '../../types/dataset';
import {
  formatNumber,
  isNullishCell,
  parseDateTimestamp,
  parseNumericValue,
} from '../../engine/formatters';
import {
  ChartEmptyState,
  formatAxisTick,
  niceTicks,
  SERIES_PALETTE,
  truncateLabel,
  useContainerWidth,
} from './chartUtils';

export type TimeBucket = 'raw' | 'day' | 'week' | 'month';
export type TimeAggregation = 'mean' | 'sum' | 'count';

interface TimeSeriesChartProps {
  rows: DataRow[];
  dateColumn: string;
  valueColumn: string | null;
  groupColumn: string | null;
  bucket: TimeBucket;
  aggregation: TimeAggregation;
}

interface TimePoint {
  ts: number;
  label: string;
  value: number;
}

interface Series {
  name: string;
  color: string;
  points: TimePoint[];
}

function getBucketInfo(ts: number, bucket: TimeBucket): { key: number; label: string } {
  const date = new Date(ts);
  if (bucket === 'day') {
    const dayTs = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return { key: dayTs, label: new Date(dayTs).toISOString().slice(0, 10) };
  }
  if (bucket === 'week') {
    const day = date.getUTCDay() || 7; // ISO Monday = 1
    const monTs = Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() - (day - 1),
    );
    return { key: monTs, label: `Wk ${new Date(monTs).toISOString().slice(0, 10)}` };
  }
  if (bucket === 'month') {
    const mTs = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    return { key: mTs, label: new Date(mTs).toISOString().slice(0, 7) };
  }
  return { key: ts, label: date.toISOString().replace('T', ' ').slice(0, 16) };
}

function formatDateTick(ts: number, spanMs: number): string {
  const d = new Date(ts);
  if (spanMs < 3 * 86400000) {
    return d.toISOString().slice(5, 16).replace('T', ' ');
  }
  if (spanMs < 180 * 86400000) {
    return d.toISOString().slice(5, 10);
  }
  return d.toISOString().slice(0, 7);
}

export function TimeSeriesChart({
  rows,
  dateColumn,
  valueColumn,
  groupColumn,
  bucket,
  aggregation,
}: TimeSeriesChartProps) {
  const [containerRef, width] = useContainerWidth(720);
  const [hoverInfo, setHoverInfo] = useState<{ seriesName: string; point: TimePoint } | null>(null);

  const effectiveAgg: TimeAggregation = valueColumn ? aggregation : 'count';

  const computed = useMemo(() => {
    const seriesBuckets = new Map<string, Map<number, { label: string; values: number[]; count: number }>>();
    const groupTotals = new Map<string, number>();

    for (let i = 0; i < rows.length; i++) {
      const ts = parseDateTimestamp(rows[i][dateColumn] ?? null);
      if (ts === null) continue;

      let num: number | null = null;
      if (effectiveAgg !== 'count' && valueColumn) {
        num = parseNumericValue(rows[i][valueColumn] ?? null);
        if (num === null) continue;
      }

      const rawGroup = groupColumn ? rows[i][groupColumn] ?? null : null;
      const groupName = groupColumn
        ? isNullishCell(rawGroup)
          ? '(null)'
          : String(rawGroup)
        : valueColumn && effectiveAgg !== 'count'
          ? valueColumn
          : 'Row Count';

      groupTotals.set(groupName, (groupTotals.get(groupName) ?? 0) + 1);

      const bInfo = getBucketInfo(ts, bucket);
      let sMap = seriesBuckets.get(groupName);
      if (!sMap) {
        sMap = new Map();
        seriesBuckets.set(groupName, sMap);
      }
      let entry = sMap.get(bInfo.key);
      if (!entry) {
        entry = { label: bInfo.label, values: [], count: 0 };
        sMap.set(bInfo.key, entry);
      }
      entry.count++;
      if (num !== null) entry.values.push(num);
    }

    if (seriesBuckets.size === 0) return null;

    const topNames = Array.from(groupTotals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([n]) => n);

    let minTs = Infinity;
    let maxTs = -Infinity;
    let minVal = Infinity;
    let maxVal = -Infinity;

    const series: Series[] = topNames.map((name, idx) => {
      const map = seriesBuckets.get(name)!;
      const points: TimePoint[] = Array.from(map.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([ts, entry]) => {
          let value = entry.count;
          if (effectiveAgg === 'sum') {
            value = entry.values.reduce((a, b) => a + b, 0);
          } else if (effectiveAgg === 'mean') {
            value = entry.values.reduce((a, b) => a + b, 0) / entry.values.length;
          }
          if (ts < minTs) minTs = ts;
          if (ts > maxTs) maxTs = ts;
          if (value < minVal) minVal = value;
          if (value > maxVal) maxVal = value;
          return { ts, label: entry.label, value };
        });

      return {
        name,
        color: SERIES_PALETTE[idx % SERIES_PALETTE.length],
        points,
      };
    });

    if (series.every((s) => s.points.length === 0)) return null;

    return {
      series,
      totalGroups: seriesBuckets.size,
      minTs,
      maxTs,
      minVal,
      maxVal,
    };
  }, [rows, dateColumn, valueColumn, groupColumn, bucket, effectiveAgg]);

  if (!computed) {
    return (
      <ChartEmptyState
        title="No valid time-series observations"
        description={`Ensure "${dateColumn}" contains valid date/timestamp strings and the selected metric column has numeric values.`}
      />
    );
  }

  const height = 330;
  const margin = { top: 20, right: 24, bottom: 44, left: 58 };
  const innerW = Math.max(120, width - margin.left - margin.right);
  const innerH = height - margin.top - margin.bottom;

  const tsSpan = computed.maxTs - computed.minTs || 1;
  const yPad = computed.maxVal === computed.minVal ? Math.abs(computed.minVal) * 0.1 || 1 : (computed.maxVal - computed.minVal) * 0.08;
  const yMin = effectiveAgg === 'count' ? 0 : computed.minVal - yPad;
  const yMax = computed.maxVal + yPad;
  const yTicks = niceTicks(yMin, yMax, 5);

  const scaleX = (ts: number) =>
    computed.minTs === computed.maxTs ? innerW / 2 : ((ts - computed.minTs) / tsSpan) * innerW;
  const scaleY = (v: number) => innerH - ((v - yTicks[0]) / ((yTicks[yTicks.length - 1] - yTicks[0]) || 1)) * innerH;

  const xTickCount = Math.min(6, Math.max(2, Math.floor(innerW / 110)));
  const xTicks =
    computed.minTs === computed.maxTs
      ? [computed.minTs]
      : Array.from({ length: xTickCount }, (_, i) => computed.minTs + (tsSpan * i) / (xTickCount - 1));

  const showSingleArea = computed.series.length === 1 && computed.series[0].points.length >= 2;
  const showDots = computed.series.every((s) => s.points.length <= 80);

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          {computed.series.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-1.5 text-slate-700">
              <span
                className="inline-block h-2 w-3.5 rounded-xs"
                style={{ backgroundColor: s.color }}
              />
              {truncateLabel(s.name, 18)}
            </span>
          ))}
        </div>
        <span className="font-mono tabular-nums">
          {bucket === 'raw' ? 'Unbucketed' : `${effectiveAgg.toUpperCase()} per ${bucket}`}
          {computed.totalGroups > 6 ? ` · top 6 of ${computed.totalGroups}` : ''}
        </span>
      </div>

      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible select-none"
        role="img"
        aria-label={`Time-series chart along ${dateColumn}`}
      >
        <g transform={`translate(${margin.left}, ${margin.top})`}>
          {/* Grid */}
          {yTicks.map((tick) => {
            const y = scaleY(tick);
            if (y < -2 || y > innerH + 2) return null;
            return (
              <g key={tick}>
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

          {/* Axes */}
          <line x1={0} x2={innerW} y1={innerH} y2={innerH} stroke="#cbd5e1" />
          {xTicks.map((ts, idx) => {
            const x = scaleX(ts);
            return (
              <g key={idx} transform={`translate(${x}, ${innerH})`}>
                <line y2={5} stroke="#cbd5e1" />
                <text
                  y={17}
                  textAnchor="middle"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {formatDateTick(ts, tsSpan)}
                </text>
              </g>
            );
          })}

          {/* Area fill for single series */}
          {showSingleArea && (() => {
            const pts = computed.series[0].points;
            const pathLine = pts
              .map((p, i) => `${i === 0 ? 'M' : 'L'}${scaleX(p.ts)},${scaleY(p.value)}`)
              .join(' ');
            const areaD = `${pathLine} L${scaleX(pts[pts.length - 1].ts)},${innerH} L${scaleX(pts[0].ts)},${innerH} Z`;
            return <path d={areaD} fill={computed.series[0].color} fillOpacity={0.09} />;
          })()}

          {/* Series lines & interactive points */}
          {computed.series.map((s) => {
            const d = s.points
              .map((p, i) => `${i === 0 ? 'M' : 'L'}${scaleX(p.ts)},${scaleY(p.value)}`)
              .join(' ');
            return (
              <g key={s.name}>
                {s.points.length >= 2 && (
                  <path
                    d={d}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {s.points.map((pt, pi) => {
                  const isHovered =
                    hoverInfo?.seriesName === s.name && hoverInfo.point.ts === pt.ts;
                  return (
                    <circle
                      key={pi}
                      cx={scaleX(pt.ts)}
                      cy={scaleY(pt.value)}
                      r={isHovered ? 5 : showDots ? 2.6 : 5}
                      fill={isHovered ? s.color : showDots ? '#ffffff' : 'transparent'}
                      stroke={isHovered || showDots ? s.color : 'transparent'}
                      strokeWidth={1.6}
                      onMouseEnter={() => setHoverInfo({ seriesName: s.name, point: pt })}
                      onMouseLeave={() => setHoverInfo(null)}
                    />
                  );
                })}
              </g>
            );
          })}

          <text
            x={innerW / 2}
            y={innerH + 36}
            textAnchor="middle"
            className="fill-slate-600 text-[11px] font-medium"
          >
            {dateColumn}
          </text>
        </g>
      </svg>

      {hoverInfo && (
        <div className="pointer-events-none absolute top-9 right-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] shadow-md backdrop-blur-xs">
          <p className="font-mono text-[10px] text-slate-500">{hoverInfo.point.label}</p>
          <p className="mt-0.5 font-semibold text-slate-900">
            {hoverInfo.seriesName}:{' '}
            <span className="font-mono text-teal-800 tabular-nums">
              {formatNumber(hoverInfo.point.value)}
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
