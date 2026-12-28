import { Calendar, Hash, Tag, ToggleLeft } from 'lucide-react';
import type { ColumnType } from '../types/dataset';

export const COLUMN_TYPE_META: Record<
  ColumnType,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  numeric: {
    label: 'Numeric',
    shortLabel: 'NUM',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    dotClass: 'bg-teal-600',
  },
  date: {
    label: 'Date / Time',
    shortLabel: 'DATE',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    dotClass: 'bg-sky-600',
  },
  boolean: {
    label: 'Boolean',
    shortLabel: 'BOOL',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-600',
  },
  categorical: {
    label: 'Categorical',
    shortLabel: 'CAT',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    dotClass: 'bg-slate-500',
  },
};

export const ALL_COLUMN_TYPES: ColumnType[] = ['numeric', 'categorical', 'boolean', 'date'];

export function ColumnTypeIcon({ type, className = 'h-3 w-3' }: { type: ColumnType; className?: string }) {
  switch (type) {
    case 'numeric':
      return <Hash className={className} />;
    case 'date':
      return <Calendar className={className} />;
    case 'boolean':
      return <ToggleLeft className={className} />;
    case 'categorical':
      return <Tag className={className} />;
  }
}

export function ColumnTypeBadge({
  type,
  overridden = false,
  compact = false,
}: {
  type: ColumnType;
  overridden?: boolean;
  compact?: boolean;
}) {
  const meta = COLUMN_TYPE_META[type];
  return (
    <span
      title={overridden ? `${meta.label} (user override)` : meta.label}
      className={`inline-flex items-center gap-1 rounded border font-mono font-medium tracking-wide ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${meta.badgeClass} ${overridden ? 'ring-1 ring-teal-500/40' : ''}`}
    >
      <ColumnTypeIcon type={type} className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      {compact ? meta.shortLabel : meta.label}
      {overridden && <span className="text-[9px] leading-none" aria-label="Overridden">*</span>}
    </span>
  );
}
