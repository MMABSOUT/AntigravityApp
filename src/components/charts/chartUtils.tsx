import { useEffect, useRef, useState, type RefObject } from 'react';
import { BarChart3 } from 'lucide-react';

export const SERIES_PALETTE = [
  '#0f766e', // teal-700
  '#0284c7', // sky-600
  '#d97706', // amber-600
  '#e11d48', // rose-600
  '#475569', // slate-600
  '#059669', // emerald-600
  '#7c3aed', // subtle secondary only for 7th+ distinct series
  '#ca8a04', // yellow-600
];

export function useContainerWidth(initialWidth = 640): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(initialWidth);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, width];
}

export function niceTicks(min: number, max: number, targetCount = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (min === max) {
    return min === 0 ? [-1, 0, 1] : [min - Math.abs(min) * 0.2, min, min + Math.abs(min) * 0.2];
  }

  const range = max - min;
  const roughStep = range / Math.max(1, targetCount - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let niceNorm = 1;
  if (norm >= 7.5) niceNorm = 10;
  else if (norm >= 3.5) niceNorm = 5;
  else if (norm >= 1.5) niceNorm = 2;
  const step = niceNorm * mag;

  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;

  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001; v += step) {
    const rounded = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(10));
    ticks.push(rounded);
    if (ticks.length > 20) break;
  }
  return ticks;
}

export function formatAxisTick(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  if (abs >= 100) return value.toFixed(0);
  if (abs >= 1) return value.toFixed(abs % 1 === 0 ? 0 : 1);
  return value.toPrecision(2);
}

export function truncateLabel(label: string, maxChars = 18): string {
  if (label.length <= maxChars) return label;
  return `${label.slice(0, maxChars - 1)}…`;
}

export interface LinearRegressionResult {
  slope: number;
  intercept: number;
  rSquared: number;
  r: number;
}

export function computeLinearRegression(
  points: Array<{ x: number; y: number }>,
): LinearRegressionResult | null {
  const n = points.length;
  if (n < 2) return null;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += points[i].x;
    sumY += points[i].y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = points[i].x - meanX;
    const dy = points[i].y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const r = syy === 0 ? 0 : Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  return { slope, intercept, r, rSquared: r * r };
}

export function correlationColor(r: number | null): { bg: string; fg: string } {
  if (r === null || !Number.isFinite(r)) {
    return { bg: '#f1f5f9', fg: '#94a3b8' };
  }
  const clamped = Math.max(-1, Math.min(1, r));
  const t = Math.abs(clamped);

  // Neutral slate-50 (248, 250, 252) -> teal-700 (15, 118, 110) for positive
  // Neutral slate-50 (248, 250, 252) -> rose-700 (190, 18, 60) for negative
  const [tr, tg, tb] = clamped >= 0 ? [15, 118, 110] : [190, 18, 60];
  const red = Math.round(248 + (tr - 248) * t);
  const green = Math.round(250 + (tg - 250) * t);
  const blue = Math.round(252 + (tb - 252) * t);

  const fg = t >= 0.52 ? '#ffffff' : '#0f172a';
  return { bg: `rgb(${red}, ${green}, ${blue})`, fg };
}

export function describeCorrelation(r: number | null): string {
  if (r === null || !Number.isFinite(r)) return 'Undefined (insufficient data or zero variance)';
  const abs = Math.abs(r);
  const dir = r >= 0 ? 'positive' : 'negative';
  if (abs >= 0.8) return `Very strong ${dir}`;
  if (abs >= 0.6) return `Strong ${dir}`;
  if (abs >= 0.4) return `Moderate ${dir}`;
  if (abs >= 0.2) return `Weak ${dir}`;
  return 'Negligible / no linear correlation';
}

export function ChartEmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex h-72 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400">
        <BarChart3 className="h-5 w-5" />
      </div>
      <p className="text-sm font-medium text-slate-700">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{description}</p>
    </div>
  );
}
