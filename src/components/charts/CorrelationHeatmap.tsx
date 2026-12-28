import { useState } from 'react';
import type { CorrelationMatrix } from '../../engine/profiler';
import {
  ChartEmptyState,
  correlationColor,
  describeCorrelation,
  truncateLabel,
} from './chartUtils';

interface CorrelationHeatmapProps {
  matrix: CorrelationMatrix;
  onSelectPair?: (xCol: string, yCol: string) => void;
}

export function CorrelationHeatmap({ matrix, onSelectPair }: CorrelationHeatmapProps) {
  const [hovered, setHovered] = useState<{ i: number; j: number } | null>(null);

  if (matrix.columns.length < 2) {
    return (
      <ChartEmptyState
        title="Need at least 2 numeric columns"
        description="Pairwise Pearson correlation requires two or more numeric fields. You can override column types in the Schema & Types tab."
      />
    );
  }

  const cols = matrix.columns;
  const k = cols.length;
  const cellSize = k <= 6 ? 64 : k <= 10 ? 52 : 42;
  const showValues = cellSize >= 42;

  const hoveredInfo = hovered
    ? {
        xCol: cols[hovered.j],
        yCol: cols[hovered.i],
        r: matrix.values[hovered.i][hovered.j],
        n: matrix.pairCounts[hovered.i][hovered.j],
      }
    : null;

  return (
    <div className="space-y-3">
      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          Pairwise Pearson <span className="font-mono font-medium text-slate-700">r</span>
          {onSelectPair ? ' — click any off-diagonal cell to open a scatter plot' : ''}
        </span>
        <div className="flex items-center gap-2 font-mono text-[10px]">
          <span className="text-rose-700">-1.0</span>
          <div
            className="h-2.5 w-28 rounded-full border border-slate-200"
            style={{
              background: 'linear-gradient(90deg, rgb(190,18,60) 0%, rgb(248,250,252) 50%, rgb(15,118,110) 100%)',
            }}
          />
          <span className="text-teal-800">+1.0</span>
        </div>
      </div>

      {/* Heatmap Matrix */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4">
        <div className="inline-block min-w-max">
          {/* Column headers */}
          <div className="flex" style={{ paddingLeft: 132 }}>
            {cols.map((col) => (
              <div
                key={`hdr-${col}`}
                style={{ width: cellSize }}
                className="flex h-20 items-end justify-center pb-2"
                title={col}
              >
                <span className="origin-bottom-left -rotate-40 translate-x-3 whitespace-nowrap font-mono text-[10px] font-medium text-slate-600">
                  {truncateLabel(col, 14)}
                </span>
              </div>
            ))}
          </div>

          {/* Rows */}
          {cols.map((rowCol, i) => (
            <div key={`row-${rowCol}`} className="flex items-center">
              <div
                title={rowCol}
                style={{ width: 132 }}
                className="shrink-0 truncate pr-3 text-right font-mono text-[11px] font-medium text-slate-700"
              >
                {rowCol}
              </div>
              {cols.map((colName, j) => {
                const r = matrix.values[i][j];
                const { bg, fg } = correlationColor(r);
                const isDiag = i === j;
                const isHovered = hovered?.i === i && hovered?.j === j;
                const clickable = Boolean(onSelectPair && !isDiag && r !== null);

                return (
                  <button
                    key={`${rowCol}-${colName}`}
                    type="button"
                    disabled={!clickable}
                    onClick={() => {
                      if (clickable && onSelectPair) {
                        onSelectPair(colName, rowCol);
                      }
                    }}
                    onMouseEnter={() => setHovered({ i, j })}
                    onMouseLeave={() => setHovered(null)}
                    style={{
                      width: cellSize,
                      height: cellSize,
                      backgroundColor: bg,
                      color: fg,
                    }}
                    title={`${rowCol} × ${colName}: ${r === null ? 'N/A' : r.toFixed(3)}`}
                    className={`flex items-center justify-center border border-white font-mono text-[11px] tabular-nums transition ${
                      clickable ? 'cursor-pointer hover:z-10' : 'cursor-default'
                    } ${isHovered ? 'z-10 ring-2 ring-slate-900' : ''}`}
                  >
                    {showValues ? (r === null ? '—' : r.toFixed(2)) : ''}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Live Inspection Readout */}
      <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
        {hoveredInfo ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-slate-900">
                {hoveredInfo.yCol} × {hoveredInfo.xCol}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600">{describeCorrelation(hoveredInfo.r)}</span>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
              <span>
                r ={' '}
                <strong className="text-slate-900">
                  {hoveredInfo.r === null ? 'N/A' : hoveredInfo.r.toFixed(4)}
                </strong>
              </span>
              {hoveredInfo.r !== null && (
                <span className="text-slate-500">
                  R² = {(hoveredInfo.r * hoveredInfo.r).toFixed(3)}
                </span>
              )}
              <span className="text-slate-500">n = {hoveredInfo.n.toLocaleString()}</span>
            </div>
          </>
        ) : (
          <span className="text-slate-500">
            Hover over a cell to inspect Pearson r, R², and paired sample count.
          </span>
        )}
      </div>
    </div>
  );
}
