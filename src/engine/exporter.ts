import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  DataRow,
  InsightAnnotation,
  LoadedDataset,
  WorkspaceNote,
} from '../types/dataset';
import { formatBytes, formatNumber } from './formatters';
import { profileDataset, type CorrelationMatrix, type DatasetProfile } from './profiler';
import { generateInsights, type InsightCard } from './insightsEngine';
import { correlationColor } from '../components/charts/chartUtils';

export interface AnalysisReportContext {
  dataset: LoadedDataset;
  profile: DatasetProfile;
  insights: InsightCard[];
  annotations: InsightAnnotation[];
  notes: WorkspaceNote[];
  generatedAt: string;
}

export function slugifyFilename(input: string, fallback = 'export'): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function sanitizeSheetName(raw: string): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').trim();
  return (cleaned || 'Data').slice(0, 31);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Cleaned / Filtered Dataset Exporters ----------

function projectRows(rows: DataRow[], columns: string[]): Array<Record<string, unknown>> {
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      out[col] = row[col] ?? null;
    }
    return out;
  });
}

export function buildCsvString(rows: DataRow[], columns: string[]): string {
  if (columns.length === 0) return '';
  if (rows.length === 0) {
    return Papa.unparse({ fields: columns, data: [] });
  }
  return Papa.unparse(projectRows(rows, columns), { columns });
}

export function exportDatasetCsv(rows: DataRow[], columns: string[], baseName: string): string {
  const csv = buildCsvString(rows, columns);
  const filename = `${slugifyFilename(baseName, 'dataset')}.csv`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function exportDatasetJson(rows: DataRow[], columns: string[], baseName: string): string {
  const projected = projectRows(rows, columns);
  const filename = `${slugifyFilename(baseName, 'dataset')}.json`;
  const blob = new Blob([JSON.stringify(projected, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function exportDatasetXlsx(
  rows: DataRow[],
  columns: string[],
  baseName: string,
  sheetName = 'Cleaned Data',
): string {
  const projected = projectRows(rows, columns);
  const worksheet =
    projected.length > 0
      ? XLSX.utils.json_to_sheet(projected, { header: columns })
      : XLSX.utils.aoa_to_sheet([columns]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sanitizeSheetName(sheetName));
  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const filename = `${slugifyFilename(baseName, 'dataset')}.xlsx`;
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, filename);
  return filename;
}

// ---------- Chart Exporters (SVG & High-Res PNG) ----------

function prepareSvgMarkup(svgElement: SVGSVGElement): {
  markup: string;
  width: number;
  height: number;
} {
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  const vb = svgElement.viewBox?.baseVal;
  const rect = svgElement.getBoundingClientRect();
  const width = Math.max(320, Math.round(vb && vb.width > 0 ? vb.width : rect.width || 720));
  const height = Math.max(180, Math.round(vb && vb.height > 0 ? vb.height : rect.height || 340));

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`);

  // Ensure crisp readable fonts and solid white canvas when opened outside the app
  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.textContent = `
    text { font-family: "Inter", ui-sans-serif, system-ui, -apple-system, sans-serif; }
    .font-mono { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace; }
  `;
  clone.insertBefore(styleEl, clone.firstChild);

  const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bgRect.setAttribute('x', '0');
  bgRect.setAttribute('y', '0');
  bgRect.setAttribute('width', String(width));
  bgRect.setAttribute('height', String(height));
  bgRect.setAttribute('fill', '#ffffff');
  clone.insertBefore(bgRect, styleEl.nextSibling);

  const serializer = new XMLSerializer();
  return { markup: serializer.serializeToString(clone), width, height };
}

export function exportChartSvg(svgElement: SVGSVGElement, baseName: string): string {
  const { markup } = prepareSvgMarkup(svgElement);
  const filename = `${slugifyFilename(baseName, 'chart')}.svg`;
  const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function exportChartPng(
  svgElement: SVGSVGElement,
  baseName: string,
  scale = 3,
): Promise<string> {
  const { markup, width, height } = prepareSvgMarkup(svgElement);
  const filename = `${slugifyFilename(baseName, 'chart')}.png`;
  const svgBlob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to rasterize SVG chart to PNG.'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Unable to encode PNG blob.'));
      }, 'image/png');
    });

    triggerBlobDownload(pngBlob, filename);
    return filename;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function renderCorrelationMatrixSvg(matrix: CorrelationMatrix, title: string): SVGSVGElement {
  const cols = matrix.columns;
  const k = cols.length;
  const cell = k <= 6 ? 60 : k <= 10 ? 48 : 38;
  const leftPad = 140;
  const topPad = 110;
  const rightPad = 28;
  const bottomPad = 48;
  const width = leftPad + k * cell + rightPad;
  const height = topPad + k * cell + bottomPad;

  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const node = document.createElementNS(ns, tag);
    for (const [key, val] of Object.entries(attrs)) {
      node.setAttribute(key, String(val));
    }
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const svg = el('svg', {
    xmlns: ns,
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
  }) as SVGSVGElement;

  svg.appendChild(el('rect', { x: 0, y: 0, width, height, fill: '#ffffff' }));
  svg.appendChild(
    el(
      'text',
      { x: 20, y: 26, fill: '#0f172a', 'font-size': 14, 'font-weight': 600 },
      title,
    ),
  );

  for (let i = 0; i < k; i++) {
    // Column headers rotated
    const cx = leftPad + i * cell + cell / 2;
    svg.appendChild(
      el(
        'text',
        {
          x: cx,
          y: topPad - 8,
          fill: '#475569',
          'font-size': 10,
          'text-anchor': 'start',
          transform: `rotate(-38 ${cx} ${topPad - 8})`,
        },
        cols[i].length > 16 ? `${cols[i].slice(0, 15)}…` : cols[i],
      ),
    );

    // Row label
    const ry = topPad + i * cell + cell / 2;
    svg.appendChild(
      el(
        'text',
        {
          x: leftPad - 10,
          y: ry,
          dy: '0.32em',
          fill: '#334155',
          'font-size': 10,
          'text-anchor': 'end',
        },
        cols[i].length > 18 ? `${cols[i].slice(0, 17)}…` : cols[i],
      ),
    );

    // Cells
    for (let j = 0; j < k; j++) {
      const r = matrix.values[i][j];
      const { bg, fg } = correlationColor(r);
      const x = leftPad + j * cell;
      const y = topPad + i * cell;
      svg.appendChild(
        el('rect', {
          x,
          y,
          width: cell,
          height: cell,
          fill: bg,
          stroke: '#ffffff',
          'stroke-width': 1.5,
        }),
      );
      svg.appendChild(
        el(
          'text',
          {
            x: x + cell / 2,
            y: y + cell / 2,
            dy: '0.35em',
            fill: fg,
            'font-size': 10,
            'text-anchor': 'middle',
            class: 'font-mono',
          },
          r === null ? '—' : r.toFixed(2),
        ),
      );
    }
  }

  // Footer legend
  svg.appendChild(
    el(
      'text',
      { x: leftPad, y: height - 18, fill: '#64748b', 'font-size': 10 },
      'Pearson r scale: -1.0 (rose) → 0.0 (neutral) → +1.0 (teal)',
    ),
  );

  return svg;
}

// ---------- Analysis Report Builder ----------

export function buildAnalysisReportContext(
  dataset: LoadedDataset,
  annotations: InsightAnnotation[],
  notes: WorkspaceNote[],
): AnalysisReportContext {
  const profile = profileDataset(dataset);
  const insights = generateInsights(dataset, profile);
  return {
    dataset,
    profile,
    insights,
    annotations,
    notes,
    generatedAt: new Date().toISOString(),
  };
}

function getStrongCorrelations(matrix: CorrelationMatrix) {
  const pairs: Array<{ colA: string; colB: string; r: number; rSquared: number; n: number }> = [];
  for (let i = 0; i < matrix.columns.length; i++) {
    for (let j = i + 1; j < matrix.columns.length; j++) {
      const r = matrix.values[i][j];
      if (r !== null && Math.abs(r) >= 0.5) {
        pairs.push({
          colA: matrix.columns[i],
          colB: matrix.columns[j],
          r,
          rSquared: r * r,
          n: matrix.pairCounts[i][j],
        });
      }
    }
  }
  return pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
}

function formatSeverityLabel(severity: InsightCard['severity']): string {
  if (severity === 'high_impact') return 'High Impact';
  if (severity === 'warning') return 'Warning';
  return 'Info';
}

// ---------- Markdown Report (.md) ----------

export function buildMarkdownReport(ctx: AnalysisReportContext): string {
  const { dataset, profile, insights, annotations, notes, generatedAt } = ctx;
  const meta = dataset.metadata;
  const annMap = new Map(annotations.map((a) => [a.insightId, a]));
  const corrPairs = getStrongCorrelations(profile.correlationMatrix);

  const lines: string[] = [
    `# Exploratory Data Analysis Report: ${meta.name}`,
    '',
    `> Generated by **Antigravity EDA** on \`${generatedAt.replace('T', ' ').slice(0, 19)} UTC\` (100% client-side).`,
    '',
    '## 1. Dataset Metadata & Overview',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Source File | \`${escapeMdCell(meta.sourceFileName)}\` |`,
    `| Format | ${meta.format.toUpperCase()}${meta.sheetName ? ` (Sheet: ${escapeMdCell(meta.sheetName)})` : ''} |`,
    `| Rows | ${profile.rowCount.toLocaleString()} (${profile.completeRowCount.toLocaleString()} complete) |`,
    `| Columns | ${profile.columnCount} |`,
    `| Missing Cells | ${profile.missingCells.toLocaleString()} / ${profile.totalCells.toLocaleString()} (${profile.missingCellPct.toFixed(1)}%) |`,
    `| Duplicate Rows | ${profile.duplicateRowCount.toLocaleString()} |`,
    `| Footprint | ${formatBytes(meta.memoryBytes)} est. memory · ${formatBytes(meta.storageBytes)} IndexedDB |`,
    '',
    '## 2. Column Summary Statistics',
    '',
    '| Column | Type | Non-Null | Missing % | Unique | Mean | Median | Std Dev | Min | Q1 | Q3 | Max | Skew | Notes / Top Values |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ];

  for (const col of profile.columns) {
    const n = col.numeric;
    const detail = n
      ? `${n.outlierCount} outlier(s)`
      : col.minDate && col.maxDate
        ? `${col.minDate} → ${col.maxDate}`
        : col.topValues
            .slice(0, 3)
            .map((t) => `${t.value} (${t.pct}%)`)
            .join(', ') || '—';

    lines.push(
      `| \`${escapeMdCell(col.name)}\` | ${col.type}${col.isOverridden ? '*' : ''} | ${col.nonNullCount.toLocaleString()} | ${col.nullPct.toFixed(1)}% | ${col.uniqueCount.toLocaleString()} | ${n ? formatNumber(n.mean) : '—'} | ${n ? formatNumber(n.median) : '—'} | ${n ? formatNumber(n.stdDev) : '—'} | ${n ? formatNumber(n.min) : '—'} | ${n ? formatNumber(n.q1) : '—'} | ${n ? formatNumber(n.q3) : '—'} | ${n ? formatNumber(n.max) : '—'} | ${n?.skewness !== null && n ? n.skewness.toFixed(2) : '—'} | ${escapeMdCell(detail)} |`,
    );
  }

  lines.push('', '## 3. Notable Pearson Correlations (|r| ≥ 0.5)', '');
  if (corrPairs.length === 0) {
    lines.push('_No numeric column pairs with |r| ≥ 0.5 were found._');
  } else {
    lines.push('| Column A | Column B | Pearson r | R² | Pairs (n) |', '| --- | --- | ---: | ---: | ---: |');
    for (const p of corrPairs.slice(0, 20)) {
      lines.push(
        `| \`${escapeMdCell(p.colA)}\` | \`${escapeMdCell(p.colB)}\` | ${p.r.toFixed(3)} | ${p.rSquared.toFixed(3)} | ${p.n.toLocaleString()} |`,
      );
    }
  }

  lines.push('', '## 4. Automated Insights', '');
  if (insights.length === 0) {
    lines.push('_No automated anomalies or strong statistical flags triggered._');
  } else {
    const sorted = [...insights].sort((a, b) => {
      const ap = annMap.get(a.id)?.pinned ? 1 : 0;
      const bp = annMap.get(b.id)?.pinned ? 1 : 0;
      return bp - ap;
    });
    for (const ins of sorted) {
      const ann = annMap.get(ins.id);
      const pinTag = ann?.pinned ? ' [PINNED]' : '';
      lines.push(`### [${formatSeverityLabel(ins.severity)}]${pinTag} ${ins.title}`);
      lines.push('');
      lines.push(ins.summary);
      lines.push('');
      lines.push(`- **Recommendation:** ${ins.recommendation}`);
      if (ins.metrics.length > 0) {
        lines.push(`- **Metrics:** ${ins.metrics.map((m) => `${m.label}: \`${m.value}\``).join(' · ')}`);
      }
      if (ann?.note) {
        lines.push(`- **Analyst Note:** ${ann.note.replace(/\r?\n/g, ' ')}`);
      }
      lines.push('');
    }
  }

  lines.push('## 5. Analyst & Workspace Notes', '');
  if (notes.length === 0) {
    lines.push('_No saved workspace notes for this dataset._');
  } else {
    for (const note of notes) {
      lines.push(`### ${note.title}`, '', note.content || '_Empty note._', '');
    }
  }

  return `${lines.join('\n')}\n`;
}

export function exportMarkdownReport(ctx: AnalysisReportContext): string {
  const md = buildMarkdownReport(ctx);
  const filename = `${slugifyFilename(ctx.dataset.metadata.name, 'eda')}-report.md`;
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

// ---------- Standalone HTML Report (.html) ----------

export function buildHtmlReport(ctx: AnalysisReportContext): string {
  const { dataset, profile, insights, annotations, notes, generatedAt } = ctx;
  const meta = dataset.metadata;
  const annMap = new Map(annotations.map((a) => [a.insightId, a]));
  const corrPairs = getStrongCorrelations(profile.correlationMatrix);

  const summaryRows = profile.columns
    .map((col) => {
      const n = col.numeric;
      const detail = n
        ? `${n.outlierCount} outlier(s)`
        : col.minDate && col.maxDate
          ? `${col.minDate} → ${col.maxDate}`
          : col.topValues
              .slice(0, 3)
              .map((t) => `${t.value} (${t.pct}%)`)
              .join(', ') || '—';

      return `<tr>
        <td class="mono strong">${escapeHtml(col.name)}</td>
        <td><span class="badge">${escapeHtml(col.type)}${col.isOverridden ? '*' : ''}</span></td>
        <td class="num">${col.nonNullCount.toLocaleString()}</td>
        <td class="num ${col.nullPct > 15 ? 'warn-text' : ''}">${col.nullPct.toFixed(1)}%</td>
        <td class="num">${col.uniqueCount.toLocaleString()}</td>
        <td class="num">${n ? formatNumber(n.mean) : '—'}</td>
        <td class="num">${n ? formatNumber(n.median) : '—'}</td>
        <td class="num">${n ? formatNumber(n.stdDev) : '—'}</td>
        <td class="num">${n ? formatNumber(n.min) : '—'}</td>
        <td class="num">${n ? formatNumber(n.q1) : '—'}</td>
        <td class="num">${n ? formatNumber(n.q3) : '—'}</td>
        <td class="num">${n ? formatNumber(n.max) : '—'}</td>
        <td class="num">${n?.skewness !== null && n ? n.skewness.toFixed(2) : '—'}</td>
        <td>${escapeHtml(detail)}</td>
      </tr>`;
    })
    .join('\n');

  const corrHtml =
    corrPairs.length === 0
      ? '<p class="muted">No numeric column pairs with |r| ≥ 0.5 were found.</p>'
      : `<table><thead><tr><th>Column A</th><th>Column B</th><th class="num">Pearson r</th><th class="num">R²</th><th class="num">Pairs (n)</th></tr></thead><tbody>${corrPairs
          .slice(0, 20)
          .map(
            (p) =>
              `<tr><td class="mono">${escapeHtml(p.colA)}</td><td class="mono">${escapeHtml(p.colB)}</td><td class="num mono">${p.r.toFixed(3)}</td><td class="num mono">${p.rSquared.toFixed(3)}</td><td class="num mono">${p.n.toLocaleString()}</td></tr>`,
          )
          .join('')}</tbody></table>`;

  const insightsHtml =
    insights.length === 0
      ? '<p class="muted">No automated anomalies or strong statistical flags triggered.</p>'
      : [...insights]
          .sort((a, b) => (annMap.get(b.id)?.pinned ? 1 : 0) - (annMap.get(a.id)?.pinned ? 1 : 0))
          .map((ins) => {
            const ann = annMap.get(ins.id);
            const sevClass =
              ins.severity === 'high_impact'
                ? 'sev-high'
                : ins.severity === 'warning'
                  ? 'sev-warn'
                  : 'sev-info';
            return `<div class="card">
              <div class="card-head">
                <span class="pill ${sevClass}">${escapeHtml(formatSeverityLabel(ins.severity))}</span>
                ${ann?.pinned ? '<span class="pill pill-pin">Pinned</span>' : ''}
              </div>
              <h3>${escapeHtml(ins.title)}</h3>
              <p>${escapeHtml(ins.summary)}</p>
              <p class="rec"><strong>Recommendation:</strong> ${escapeHtml(ins.recommendation)}</p>
              ${ann?.note ? `<div class="note-box"><strong>Analyst Note:</strong> ${escapeHtml(ann.note)}</div>` : ''}
            </div>`;
          })
          .join('\n');

  const notesHtml =
    notes.length === 0
      ? '<p class="muted">No saved workspace notes for this dataset.</p>'
      : notes
          .map(
            (note) =>
              `<div class="card"><h3>${escapeHtml(note.title)}</h3><pre>${escapeHtml(note.content || '')}</pre></div>`,
          )
          .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>EDA Report — ${escapeHtml(meta.name)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px 24px; line-height: 1.5; }
    .container { max-width: 1120px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; }
    header { border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 24px; }
    h1 { font-size: 22px; margin: 0 0 6px; }
    h2 { font-size: 16px; margin: 28px 0 12px; padding-bottom: 6px; border-bottom: 1px solid #f1f5f9; color: #0f766e; }
    h3 { font-size: 14px; margin: 6px 0; }
    .meta { font-size: 12px; color: #64748b; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; background: #f8fafc; }
    .kpi-label { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi-val { font-family: ui-monospace, Menlo, monospace; font-size: 20px; font-weight: 700; margin-top: 4px; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 8px; text-align: left; white-space: nowrap; }
    th { background: #f8fafc; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
    .num { text-align: right; font-family: ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .mono { font-family: ui-monospace, Menlo, monospace; }
    .strong { font-weight: 600; }
    .warn-text { color: #b45309; font-weight: 600; }
    .badge { font-family: ui-monospace, Menlo, monospace; font-size: 10px; padding: 2px 6px; border-radius: 4px; background: #f1f5f9; color: #334155; }
    .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 10px; break-inside: avoid; }
    .card p { font-size: 12px; color: #334155; margin: 4px 0; }
    .rec { color: #475569; }
    .card-head { display: flex; gap: 6px; margin-bottom: 4px; }
    .pill { font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 999px; border: 1px solid #cbd5e1; }
    .sev-high { background: #fff1f2; color: #9f1239; border-color: #fecdd3; }
    .sev-warn { background: #fffbeb; color: #92400e; border-color: #fde68a; }
    .sev-info { background: #f0f9ff; color: #075985; border-color: #bae6fd; }
    .pill-pin { background: #f0fdfa; color: #115e59; border-color: #99f6e4; }
    .note-box { margin-top: 8px; background: #f0fdfa; border: 1px solid #ccfbf1; padding: 8px 10px; border-radius: 6px; font-size: 12px; }
    pre { white-space: pre-wrap; font-family: ui-monospace, Menlo, monospace; font-size: 11px; background: #f8fafc; padding: 10px; border-radius: 6px; margin: 6px 0 0; }
    .muted { font-size: 12px; color: #64748b; font-style: italic; }
    @media print { body { background: #fff; padding: 0; } .container { border: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>Exploratory Data Analysis Report: ${escapeHtml(meta.name)}</h1>
      <div class="meta">Source: ${escapeHtml(meta.sourceFileName)} · Format: ${escapeHtml(meta.format.toUpperCase())}${meta.sheetName ? ` (Sheet: ${escapeHtml(meta.sheetName)})` : ''} · Generated: ${escapeHtml(generatedAt.replace('T', ' ').slice(0, 19))} UTC · Antigravity EDA</div>
    </header>
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Rows</div><div class="kpi-val">${profile.rowCount.toLocaleString()}</div></div>
      <div class="kpi"><div class="kpi-label">Columns</div><div class="kpi-val">${profile.columnCount}</div></div>
      <div class="kpi"><div class="kpi-label">Missing Cells</div><div class="kpi-val">${profile.missingCellPct.toFixed(1)}%</div></div>
      <div class="kpi"><div class="kpi-label">Duplicate Rows</div><div class="kpi-val">${profile.duplicateRowCount.toLocaleString()}</div></div>
      <div class="kpi"><div class="kpi-label">Memory / Disk</div><div class="kpi-val" style="font-size:15px">${escapeHtml(formatBytes(meta.memoryBytes))} / ${escapeHtml(formatBytes(meta.storageBytes))}</div></div>
    </div>
    <h2>Column Summary Statistics</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Column</th><th>Type</th><th class="num">Non-Null</th><th class="num">Missing</th><th class="num">Unique</th><th class="num">Mean</th><th class="num">Median</th><th class="num">Std Dev</th><th class="num">Min</th><th class="num">Q1</th><th class="num">Q3</th><th class="num">Max</th><th class="num">Skew</th><th>Details</th></tr>
        </thead>
        <tbody>${summaryRows}</tbody>
      </table>
    </div>
    <h2>Notable Pearson Correlations (|r| ≥ 0.5)</h2>
    <div class="table-wrap">${corrHtml}</div>
    <h2>Automated Insights (${insights.length})</h2>
    ${insightsHtml}
    <h2>Analyst &amp; Workspace Notes (${notes.length})</h2>
    ${notesHtml}
  </div>
</body>
</html>`;
}

export function exportHtmlReport(ctx: AnalysisReportContext): string {
  const html = buildHtmlReport(ctx);
  const filename = `${slugifyFilename(ctx.dataset.metadata.name, 'eda')}-report.html`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

// ---------- Multi-Page PDF Report (.pdf via jsPDF + jspdf-autotable) ----------

type JsPdfWithAutoTable = jsPDF & { lastAutoTable?: { finalY: number } };

export function exportPdfReport(ctx: AnalysisReportContext): string {
  const { dataset, profile, insights, annotations, notes, generatedAt } = ctx;
  const meta = dataset.metadata;
  const annMap = new Map(annotations.map((a) => [a.insightId, a]));
  const corrPairs = getStrongCorrelations(profile.correlationMatrix);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' }) as JsPdfWithAutoTable;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;

  // Title banner
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageWidth, 56, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`Antigravity EDA Report — ${meta.name}`, margin, 26);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Source: ${meta.sourceFileName}  |  Format: ${meta.format.toUpperCase()}${meta.sheetName ? ` (${meta.sheetName})` : ''}  |  Generated: ${generatedAt.replace('T', ' ').slice(0, 19)} UTC`,
    margin,
    43,
  );

  // KPI strip
  let cursorY = 76;
  const kpis = [
    { label: 'Rows', value: profile.rowCount.toLocaleString() },
    { label: 'Columns', value: String(profile.columnCount) },
    { label: 'Complete Rows', value: profile.completeRowCount.toLocaleString() },
    { label: 'Missing Cells', value: `${profile.missingCellPct.toFixed(1)}%` },
    { label: 'Duplicate Rows', value: profile.duplicateRowCount.toLocaleString() },
    { label: 'Footprint', value: `${formatBytes(meta.memoryBytes)} / ${formatBytes(meta.storageBytes)}` },
  ];
  const cardW = (pageWidth - margin * 2 - 10 * (kpis.length - 1)) / kpis.length;
  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (cardW + 10);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, cursorY, cardW, 44, 5, 5, 'FD');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.text(kpi.label.toUpperCase(), x + 10, cursorY + 16);
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(12);
    doc.text(kpi.value, x + 10, cursorY + 34);
  });

  cursorY += 64;

  // Section 1: Summary Statistics Table
  doc.setTextColor(15, 118, 110);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Column Summary Statistics', margin, cursorY);

  autoTable(doc, {
    startY: cursorY + 8,
    margin: { left: margin, right: margin },
    head: [[
      'Column', 'Type', 'Non-Null', 'Miss %', 'Unique',
      'Mean', 'Median', 'Std', 'Min', 'Q1', 'Q3', 'Max', 'Skew', 'Notes / Top',
    ]],
    body: profile.columns.map((col) => {
      const n = col.numeric;
      const detail = n
        ? `${n.outlierCount} outliers`
        : col.minDate && col.maxDate
          ? `${col.minDate} to ${col.maxDate}`
          : col.topValues.slice(0, 2).map((t) => `${t.value} (${t.pct}%)`).join(', ') || '—';
      return [
        col.name,
        `${col.type}${col.isOverridden ? '*' : ''}`,
        col.nonNullCount.toLocaleString(),
        `${col.nullPct.toFixed(1)}%`,
        col.uniqueCount.toLocaleString(),
        n ? formatNumber(n.mean) : '—',
        n ? formatNumber(n.median) : '—',
        n ? formatNumber(n.stdDev) : '—',
        n ? formatNumber(n.min) : '—',
        n ? formatNumber(n.q1) : '—',
        n ? formatNumber(n.q3) : '—',
        n ? formatNumber(n.max) : '—',
        n?.skewness !== null && n ? n.skewness.toFixed(2) : '—',
        detail,
      ];
    }),
    styles: { fontSize: 7, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 40) + 22;

  // Section 2: Correlations
  if (corrPairs.length > 0) {
    if (cursorY > pageHeight - 120) {
      doc.addPage();
      cursorY = 44;
    }
    doc.setTextColor(15, 118, 110);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('2. Notable Pearson Correlations (|r| >= 0.5)', margin, cursorY);

    autoTable(doc, {
      startY: cursorY + 8,
      margin: { left: margin, right: margin },
      head: [['Column A', 'Column B', 'Pearson r', 'R²', 'Pairs (n)']],
      body: corrPairs.slice(0, 20).map((p) => [
        p.colA,
        p.colB,
        p.r.toFixed(3),
        p.rSquared.toFixed(3),
        p.n.toLocaleString(),
      ]),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [15, 118, 110], textColor: 255 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });

    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 40) + 22;
  }

  // Section 3: Automated Insights
  if (cursorY > pageHeight - 120) {
    doc.addPage();
    cursorY = 44;
  }
  doc.setTextColor(15, 118, 110);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(`Automated Insights (${insights.length})`, margin, cursorY);

  if (insights.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('No automated anomalies or strong statistical flags triggered.', margin, cursorY + 18);
    cursorY += 34;
  } else {
    const sortedInsights = [...insights].sort(
      (a, b) => (annMap.get(b.id)?.pinned ? 1 : 0) - (annMap.get(a.id)?.pinned ? 1 : 0),
    );
    autoTable(doc, {
      startY: cursorY + 8,
      margin: { left: margin, right: margin },
      head: [['Severity', 'Category', 'Finding', 'Summary & Recommendation', 'Analyst Note']],
      body: sortedInsights.map((ins) => {
        const ann = annMap.get(ins.id);
        return [
          `${formatSeverityLabel(ins.severity)}${ann?.pinned ? ' (Pinned)' : ''}`,
          ins.category,
          ins.title,
          `${ins.summary}\nRec: ${ins.recommendation}`,
          ann?.note || '—',
        ];
      }),
      styles: { fontSize: 7.5, cellPadding: 4, overflow: 'linebreak' },
      headStyles: { fillColor: [15, 118, 110], textColor: 255 },
      columnStyles: {
        0: { cellWidth: 74 },
        1: { cellWidth: 70 },
        2: { cellWidth: 150 },
        4: { cellWidth: 140 },
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 40) + 22;
  }

  // Section 4: Workspace Notes
  if (notes.length > 0) {
    if (cursorY > pageHeight - 100) {
      doc.addPage();
      cursorY = 44;
    }
    doc.setTextColor(15, 118, 110);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(`Analyst & Workspace Notes (${notes.length})`, margin, cursorY);

    autoTable(doc, {
      startY: cursorY + 8,
      margin: { left: margin, right: margin },
      head: [['Title', 'Content']],
      body: notes.map((n) => [n.title, n.content || '—']),
      styles: { fontSize: 8, cellPadding: 5, overflow: 'linebreak' },
      headStyles: { fillColor: [15, 118, 110], textColor: 255 },
      columnStyles: { 0: { cellWidth: 170 } },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
  }

  // Page numbers footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 16, { align: 'right' });
    doc.text('Generated locally by Antigravity EDA', margin, pageHeight - 16);
  }

  const filename = `${slugifyFilename(meta.name, 'eda')}-report.pdf`;
  doc.save(filename);
  return filename;
}
