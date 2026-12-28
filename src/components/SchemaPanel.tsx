import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { ColumnType, DatasetMetadata } from '../types/dataset';
import { getEffectiveColumnType } from '../engine/schemaInference';
import { ALL_COLUMN_TYPES, COLUMN_TYPE_META, ColumnTypeBadge } from './ColumnTypeBadge';

interface SchemaPanelProps {
  metadata: DatasetMetadata;
  onOverrideColumnType: (columnName: string, type: ColumnType | null) => Promise<void>;
}

export function SchemaPanel({ metadata, onOverrideColumnType }: SchemaPanelProps) {
  const overrideCount = Object.keys(metadata.columnOverrides).length;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Schema &amp; Type Overrides
          </h1>
          <p className="mt-0.5 text-xs text-slate-600">
            Inferred automatically from your dataset. Manual type overrides persist in IndexedDB
            and update grid sorting and formatting immediately.
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono text-xs text-slate-600">
          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 tabular-nums">
            {metadata.columnCount} columns
          </span>
          <span className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-teal-800 tabular-nums">
            {overrideCount} override{overrideCount === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                <th className="px-4 py-3">Column</th>
                <th className="px-4 py-3">Inferred</th>
                <th className="px-4 py-3">Active Type (Override)</th>
                <th className="px-4 py-3 text-right">Non-Null</th>
                <th className="px-4 py-3 text-right">Missing</th>
                <th className="px-4 py-3 text-right">Unique</th>
                <th className="px-4 py-3">Samples</th>
                <th className="px-4 py-3">Diagnostics</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {metadata.schema.map((col) => {
                const effectiveType = getEffectiveColumnType(col, metadata.columnOverrides);
                const isOverridden = Boolean(metadata.columnOverrides[col.name]);
                const completenessPct = metadata.rowCount > 0 ? Math.max(0, 100 - col.nullPct) : 0;

                return (
                  <tr key={col.name} className="align-top transition-colors hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900">
                      {col.name}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <ColumnTypeBadge type={col.inferredType} compact />
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {Math.round(col.confidence * 100)}% match
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Active type for ${col.name}`}
                          value={effectiveType}
                          onChange={(e) => {
                            const nextType = e.target.value as ColumnType;
                            void onOverrideColumnType(
                              col.name,
                              nextType === col.inferredType ? null : nextType,
                            );
                          }}
                          className={`rounded-md border px-2 py-1 text-xs font-medium focus:border-teal-400 focus:outline-none ${
                            isOverridden
                              ? 'border-teal-300 bg-teal-50 text-teal-900'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {ALL_COLUMN_TYPES.map((typeOption) => (
                            <option key={typeOption} value={typeOption}>
                              {COLUMN_TYPE_META[typeOption].label}
                            </option>
                          ))}
                        </select>
                        {isOverridden && (
                          <button
                            type="button"
                            title="Reset to inferred type"
                            onClick={() => void onOverrideColumnType(col.name, null)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-mono text-[11px] text-slate-700 tabular-nums">
                        {col.nonNullCount.toLocaleString()}
                      </div>
                      <div className="mt-1 ml-auto h-1 w-14 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-teal-600"
                          style={{ width: `${completenessPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[11px] tabular-nums">
                      <span className={col.nullCount > 0 ? 'text-amber-700 font-medium' : 'text-slate-400'}>
                        {col.nullCount.toLocaleString()}
                      </span>
                      <div className="text-[10px] text-slate-400">{col.nullPct}%</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[11px] text-slate-700 tabular-nums">
                      {col.uniqueCount.toLocaleString()}
                    </td>
                    <td className="max-w-[220px] px-4 py-3">
                      {col.sampleValues.length === 0 ? (
                        <span className="font-mono text-[10px] text-slate-300 italic">empty</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {col.sampleValues.slice(0, 3).map((sample, idx) => (
                            <span
                              key={idx}
                              className="max-w-[160px] truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600"
                            >
                              {sample}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="max-w-[240px] px-4 py-3">
                      {col.warnings.length === 0 ? (
                        <span className="text-[11px] text-emerald-700">Healthy</span>
                      ) : (
                        <ul className="space-y-1">
                          {col.warnings.map((warning, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-1.5 text-[11px] text-amber-800"
                            >
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
                              <span>{warning}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
