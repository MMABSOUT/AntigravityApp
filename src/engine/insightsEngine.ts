import type { LoadedDataset } from '../types/dataset';
import { formatNumber, isNullishCell, parseBooleanValue } from './formatters';
import { profileDataset, type DatasetProfile } from './profiler';

export type InsightSeverity = 'high_impact' | 'warning' | 'info';

export type InsightCategory =
  | 'correlation'
  | 'outlier'
  | 'missing'
  | 'near_constant'
  | 'skewness'
  | 'imbalance'
  | 'duplicate';

export interface InsightActionTarget {
  chart: 'histogram' | 'boxplot' | 'bar' | 'scatter' | 'overview';
  xColumn?: string;
  yColumn?: string;
}

export interface InsightCard {
  id: string;
  category: InsightCategory;
  severity: InsightSeverity;
  score: number;
  title: string;
  summary: string;
  recommendation: string;
  columns: string[];
  metrics: Array<{ label: string; value: string }>;
  action?: InsightActionTarget;
}

const SEVERITY_RANK: Record<InsightSeverity, number> = {
  high_impact: 3,
  warning: 2,
  info: 1,
};

function computeTopValueShare(
  dataset: LoadedDataset,
  columnName: string,
  isBoolean: boolean,
): { value: string; count: number; pct: number; nonNullCount: number; uniqueCount: number } | null {
  const counts = new Map<string, number>();
  let nonNullCount = 0;

  for (let i = 0; i < dataset.rows.length; i++) {
    const raw = dataset.rows[i][columnName] ?? null;
    if (isNullishCell(raw)) continue;
    nonNullCount++;
    const key =
      isBoolean && parseBooleanValue(raw) !== null
        ? String(parseBooleanValue(raw))
        : String(raw);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  if (nonNullCount === 0) return null;

  let topVal = '';
  let topCount = 0;
  for (const [val, count] of counts.entries()) {
    if (count > topCount) {
      topCount = count;
      topVal = val;
    }
  }

  return {
    value: topVal,
    count: topCount,
    pct: (topCount / nonNullCount) * 100,
    nonNullCount,
    uniqueCount: counts.size,
  };
}

export function generateInsights(
  dataset: LoadedDataset,
  existingProfile?: DatasetProfile,
): InsightCard[] {
  const profile = existingProfile ?? profileDataset(dataset);
  const insights: InsightCard[] = [];

  if (profile.rowCount === 0 || profile.columnCount === 0) {
    return insights;
  }

  // 1. Exact duplicate rows
  if (profile.duplicateRowCount > 0) {
    const dupPct = (profile.duplicateRowCount / profile.rowCount) * 100;
    const severity: InsightSeverity = dupPct >= 10 ? 'high_impact' : 'warning';
    insights.push({
      id: 'duplicate:rows',
      category: 'duplicate',
      severity,
      score: Math.min(95, 55 + dupPct * 1.5),
      title: `${profile.duplicateRowCount.toLocaleString()} exact duplicate row${profile.duplicateRowCount === 1 ? '' : 's'} detected`,
      summary: `${dupPct.toFixed(1)}% of rows (${profile.duplicateRowCount.toLocaleString()} of ${profile.rowCount.toLocaleString()}) are exact duplicates, which can skew averages, counts, and correlation estimates.`,
      recommendation: 'Use "Drop Duplicates" in EDA Studio → Overview & Quality before modeling.',
      columns: [],
      metrics: [
        { label: 'Duplicates', value: profile.duplicateRowCount.toLocaleString() },
        { label: 'Share', value: `${dupPct.toFixed(1)}%` },
      ],
      action: { chart: 'overview' },
    });
  }

  // 2. Strong positive/negative correlations (|r| >= 0.7)
  const corr = profile.correlationMatrix;
  for (let i = 0; i < corr.columns.length; i++) {
    for (let j = i + 1; j < corr.columns.length; j++) {
      const r = corr.values[i][j];
      if (r === null || !Number.isFinite(r)) continue;
      const absR = Math.abs(r);
      if (absR < 0.7) continue;

      const colA = corr.columns[i];
      const colB = corr.columns[j];
      const n = corr.pairCounts[i][j];
      const direction = r >= 0 ? 'positive' : 'negative';
      const severity: InsightSeverity = absR >= 0.85 ? 'high_impact' : 'info';

      insights.push({
        id: `corr:${colA}:${colB}`,
        category: 'correlation',
        severity,
        score: Math.round(absR * 100),
        title: `Strong ${direction} correlation: ${colA} & ${colB}`,
        summary: `Pearson r = ${r.toFixed(3)} (R² = ${(r * r).toFixed(3)}) across ${n.toLocaleString()} paired rows. Values move strongly ${r >= 0 ? 'together' : 'in opposite directions'}.`,
        recommendation:
          absR >= 0.9
            ? 'Check for redundant/derived features or potential multicollinearity before fitting linear models.'
            : 'Inspect this pair in a scatter plot to confirm linearity and check for group effects.',
        columns: [colA, colB],
        metrics: [
          { label: 'Pearson r', value: r.toFixed(3) },
          { label: 'R²', value: (r * r).toFixed(3) },
          { label: 'Pairs (n)', value: n.toLocaleString() },
        ],
        action: { chart: 'scatter', xColumn: colA, yColumn: colB },
      });
    }
  }

  // 3. Per-column rules: missing (> 15%), near-constant (> 95%), outliers (1.5*IQR), skewness (|skew| > 1.5), category imbalance
  for (const col of profile.columns) {
    // High missing values (> 15%)
    if (col.nullPct > 15) {
      const severity: InsightSeverity = col.nullPct >= 40 ? 'high_impact' : 'warning';
      insights.push({
        id: `missing:${col.name}`,
        category: 'missing',
        severity,
        score: Math.min(98, 45 + col.nullPct * 0.6),
        title: `High missingness in "${col.name}" (${col.nullPct.toFixed(1)}%)`,
        summary: `${col.nullCount.toLocaleString()} of ${col.totalCount.toLocaleString()} rows are empty or null in this column.`,
        recommendation:
          col.nullPct >= 60
            ? 'Consider dropping this column unless missingness itself carries domain signal.'
            : col.type === 'numeric'
              ? 'Impute missing values with median/mean or verify upstream data extraction.'
              : 'Impute with mode or label missing entries explicitly as an "Unknown" category.',
        columns: [col.name],
        metrics: [
          { label: 'Missing', value: col.nullCount.toLocaleString() },
          { label: 'Missing %', value: `${col.nullPct.toFixed(1)}%` },
          { label: 'Non-null', value: col.nonNullCount.toLocaleString() },
        ],
        action: { chart: 'overview' },
      });
    }

    // Near-constant (> 95% single value)
    let flaggedNearConstant = false;
    if (col.nonNullCount >= 5) {
      const topInfo = computeTopValueShare(dataset, col.name, col.type === 'boolean');
      if (topInfo && topInfo.pct > 95) {
        flaggedNearConstant = true;
        const isConstant = topInfo.uniqueCount === 1;
        insights.push({
          id: `near_const:${col.name}`,
          category: 'near_constant',
          severity: isConstant ? 'warning' : 'info',
          score: isConstant ? 74 : 58,
          title: isConstant
            ? `Constant column: "${col.name}"`
            : `Near-constant column: "${col.name}" (${topInfo.pct.toFixed(1)}%)`,
          summary: isConstant
            ? `All ${topInfo.nonNullCount.toLocaleString()} non-null values equal "${topInfo.value}", providing zero variance for analysis.`
            : `${topInfo.pct.toFixed(1)}% of non-null rows (${topInfo.count.toLocaleString()} / ${topInfo.nonNullCount.toLocaleString()}) share the single value "${topInfo.value}".`,
          recommendation: isConstant
            ? 'Safe candidate to drop unless needed as a dataset identifier or metadata tag.'
            : 'Verify whether rare values represent critical anomalies or noise before dropping.',
          columns: [col.name],
          metrics: [
            { label: 'Dominant value', value: topInfo.value.length > 18 ? `${topInfo.value.slice(0, 15)}…` : topInfo.value },
            { label: 'Share', value: `${topInfo.pct.toFixed(1)}%` },
            { label: 'Unique', value: topInfo.uniqueCount.toLocaleString() },
          ],
          action: { chart: 'bar', xColumn: col.name },
        });
      }
    }

    // Numeric rules: Outliers (1.5 * IQR) and Skewness (|skew| > 1.5)
    if (col.numeric) {
      const stats = col.numeric;
      if (stats.outlierCount > 0 && stats.iqr > 0) {
        const lowerBound = stats.q1 - 1.5 * stats.iqr;
        const upperBound = stats.q3 + 1.5 * stats.iqr;
        const outlierPct = (stats.outlierCount / stats.numericCount) * 100;
        const severity: InsightSeverity =
          outlierPct >= 8 || stats.outlierCount >= 15 ? 'high_impact' : outlierPct >= 3 ? 'warning' : 'info';

        insights.push({
          id: `outlier:${col.name}`,
          category: 'outlier',
          severity,
          score: Math.min(92, 50 + outlierPct * 3.5 + Math.min(12, stats.outlierCount * 0.4)),
          title: `${stats.outlierCount.toLocaleString()} outlier${stats.outlierCount === 1 ? '' : 's'} in "${col.name}"`,
          summary: `${outlierPct.toFixed(1)}% of numeric values fall outside the 1.5 × IQR fence [${formatNumber(lowerBound)}, ${formatNumber(upperBound)}]. Observed range is [${formatNumber(stats.min)}, ${formatNumber(stats.max)}].`,
          recommendation:
            'Inspect extreme points in a box plot to decide whether they are genuine anomalies (keep/flag) or data-entry errors (cap/clean).',
          columns: [col.name],
          metrics: [
            { label: 'Outliers', value: stats.outlierCount.toLocaleString() },
            { label: 'Lower bound', value: formatNumber(lowerBound) },
            { label: 'Upper bound', value: formatNumber(upperBound) },
            { label: 'Share', value: `${outlierPct.toFixed(1)}%` },
          ],
          action: { chart: 'boxplot', xColumn: col.name },
        });
      }

      if (stats.skewness !== null && Math.abs(stats.skewness) > 1.5) {
        const absSkew = Math.abs(stats.skewness);
        const dirLabel = stats.skewness > 0 ? 'right (positive)' : 'left (negative)';
        const severity: InsightSeverity = absSkew > 2.5 ? 'high_impact' : 'warning';

        insights.push({
          id: `skew:${col.name}`,
          category: 'skewness',
          severity,
          score: Math.min(90, 52 + Math.min(35, (absSkew - 1.5) * 14)),
          title: `Highly skewed distribution: "${col.name}"`,
          summary: `Distribution is heavily skewed ${dirLabel} (skewness = ${stats.skewness.toFixed(2)}). Mean (${formatNumber(stats.mean)}) diverges from median (${formatNumber(stats.median)}).`,
          recommendation:
            stats.min > 0
              ? 'Consider log/Box-Cox transformation for modeling, and prefer median/IQR over mean/std dev for reporting.'
              : 'Prefer median and IQR when summarizing this column since extreme tails pull the mean.',
          columns: [col.name],
          metrics: [
            { label: 'Skewness', value: stats.skewness.toFixed(2) },
            { label: 'Mean', value: formatNumber(stats.mean) },
            { label: 'Median', value: formatNumber(stats.median) },
          ],
          action: { chart: 'histogram', xColumn: col.name },
        });
      }
    }

    // Significant category imbalance (for categorical & boolean columns not already flagged near-constant)
    if (
      !flaggedNearConstant &&
      (col.type === 'categorical' || col.type === 'boolean') &&
      col.uniqueCount >= 2 &&
      col.topValues.length >= 2 &&
      col.nonNullCount >= 10
    ) {
      const top = col.topValues[0];
      const runnerUp = col.topValues[1];
      if (top.pct >= 70) {
        const severity: InsightSeverity = top.pct >= 85 ? 'warning' : 'info';
        insights.push({
          id: `imbalance:${col.name}`,
          category: 'imbalance',
          severity,
          score: Math.min(82, 40 + (top.pct - 60) * 1.1),
          title: `Category imbalance in "${col.name}" (${top.pct.toFixed(1)}%)`,
          summary: `"${top.value}" accounts for ${top.pct.toFixed(1)}% of non-null rows (${top.count.toLocaleString()}), versus ${runnerUp.pct.toFixed(1)}% for "${runnerUp.value}".`,
          recommendation:
            'If using this column as a classification target or grouping key, watch for minority-class under-representation.',
          columns: [col.name],
          metrics: [
            { label: 'Top category', value: top.value.length > 18 ? `${top.value.slice(0, 15)}…` : top.value },
            { label: 'Top share', value: `${top.pct.toFixed(1)}%` },
            { label: 'Unique', value: col.uniqueCount.toLocaleString() },
          ],
          action: { chart: 'bar', xColumn: col.name },
        });
      }
    }
  }

  // Sort deterministically: High Impact -> Warning -> Info, then descending score, then id
  return insights.sort((a, b) => {
    const rankDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (rankDiff !== 0) return rankDiff;
    if (b.score !== a.score) return b.score - a.score;
    return a.id.localeCompare(b.id);
  });
}

export interface AnonymizedStatsPayload {
  datasetName: string;
  shape: {
    rows: number;
    columns: number;
    completeRows: number;
    missingCellPct: number;
    duplicateRows: number;
  };
  privacyGuarantee: string;
  columns: Array<{
    name: string;
    type: string;
    missingPct: number;
    uniqueCount: number;
    numeric?: {
      mean: number;
      median: number;
      stdDev: number;
      min: number;
      q1: number;
      q3: number;
      max: number;
      skewness: number | null;
      outlierCount: number;
    };
    dateRange?: { min: string; max: string };
    topCategories?: Array<{ label: string; pct: number }>;
  }>;
  strongCorrelations: Array<{
    pair: [string, string];
    r: number;
    n: number;
  }>;
  automatedFindings: Array<{
    severity: InsightSeverity;
    category: InsightCategory;
    title: string;
    summary: string;
  }>;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

export function buildAnonymizedStatsPayload(
  dataset: LoadedDataset,
  profile: DatasetProfile,
  insights: InsightCard[],
  options: { maskCategoryLabels?: boolean } = {},
): AnonymizedStatsPayload {
  const maskLabels = options.maskCategoryLabels ?? true;

  const strongCorrelations: AnonymizedStatsPayload['strongCorrelations'] = [];
  const corr = profile.correlationMatrix;
  for (let i = 0; i < corr.columns.length; i++) {
    for (let j = i + 1; j < corr.columns.length; j++) {
      const r = corr.values[i][j];
      if (r !== null && Math.abs(r) >= 0.5) {
        strongCorrelations.push({
          pair: [corr.columns[i], corr.columns[j]],
          r: round4(r),
          n: corr.pairCounts[i][j],
        });
      }
    }
  }
  strongCorrelations.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

  return {
    datasetName: dataset.metadata.name,
    shape: {
      rows: profile.rowCount,
      columns: profile.columnCount,
      completeRows: profile.completeRowCount,
      missingCellPct: profile.missingCellPct,
      duplicateRows: profile.duplicateRowCount,
    },
    privacyGuarantee: 'Aggregate summary statistics only — zero raw rows included.',
    columns: profile.columns.map((col) => ({
      name: col.name,
      type: col.type,
      missingPct: col.nullPct,
      uniqueCount: col.uniqueCount,
      ...(col.numeric
        ? {
            numeric: {
              mean: round4(col.numeric.mean),
              median: round4(col.numeric.median),
              stdDev: round4(col.numeric.stdDev),
              min: round4(col.numeric.min),
              q1: round4(col.numeric.q1),
              q3: round4(col.numeric.q3),
              max: round4(col.numeric.max),
              skewness: col.numeric.skewness === null ? null : round4(col.numeric.skewness),
              outlierCount: col.numeric.outlierCount,
            },
          }
        : {}),
      ...(col.minDate && col.maxDate ? { dateRange: { min: col.minDate, max: col.maxDate } } : {}),
      ...(col.topValues.length > 0
        ? {
            topCategories: col.topValues.map((item, idx) => ({
              label:
                maskLabels && col.type !== 'boolean'
                  ? `Category_${String.fromCharCode(65 + idx)}`
                  : item.value,
              pct: item.pct,
            })),
          }
        : {}),
    })),
    strongCorrelations: strongCorrelations.slice(0, 12),
    automatedFindings: insights.slice(0, 12).map((ins) => ({
      severity: ins.severity,
      category: ins.category,
      title: maskLabels && (ins.category === 'imbalance' || ins.category === 'near_constant')
        ? `${ins.category === 'imbalance' ? 'Category imbalance' : 'Near-constant column'} in "${ins.columns[0] ?? 'column'}"`
        : ins.title,
      summary: maskLabels && (ins.category === 'imbalance' || ins.category === 'near_constant')
        ? `Dominant value holds ${ins.metrics.find((m) => m.label.includes('Share') || m.label.includes('share'))?.value ?? 'high share'} of non-null rows (label masked).`
        : ins.summary,
    })),
  };
}
