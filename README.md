# Antigravity EDA

A **100% client-side, serverless Exploratory Data Analysis (EDA) workbench** built with React 19, TypeScript, Vite, Tailwind CSS v4, and IndexedDB. Upload tabular datasets, inspect schemas, clean data, explore interactive charts, run client-side SQL queries, generate deterministic statistical insights, and export publication-ready reports — all directly in your browser with **zero backend servers and zero paid APIs**.

---

## Features

### Phase 1 — Ingestion, Persistence & Preview Grid
- **Multi-Format Upload**: Drag-and-drop or browse for `.csv`, `.tsv`, `.json`, and multi-sheet `.xlsx` files (with an interactive Excel sheet selector showing row × column counts).
- **Graceful Edge-Case Handling**: Sanitizes empty/duplicate headers, flattens nested JSON, normalizes whitespace-only values to `null`, flags mixed-type cells, and surfaces actionable syntax errors.
- **Built-in Sample Datasets**: 1-click **Sales Performance (2026)** (200 rows × 12 cols) and **Sensor & Operations Metrics** (220 rows × 11 cols).
- **Persistent Browser Storage (`IndexedDB` via `idb`)**: Separates metadata and row payloads across object stores so switching datasets stays fast across browser refreshes. Includes a collapsible **Saved Datasets** sidebar with rename, inline delete confirmation, storage size inspector, and browser quota meter.
- **Interactive Data Preview Grid**: Paginated (`25`/`50`/`100`/`250`), debounced global search, nulls-last type-aware sorting, inline column type override popover, and saved filter views.

### Phase 2 — Profiling Engine & Interactive Visualizations
- **Statistical Profiler (`src/engine/profiler.ts`)**: Per-column metrics honoring user type overrides — non-null count, missing count & `%`, unique cardinality, mean, median, sample std dev, min, Q1 (25%), Q3 (75%), IQR, max, adjusted Fisher-Pearson skewness ($G_1$), `1.5 × IQR` outlier count, date ranges, and top-5 frequent categorical values — plus a **pairwise Pearson correlation matrix**.
- **Data Cleaning Actions**: `Drop Duplicates`, per-column `Fill Mean` / `Fill Median` / `Fill Mode`, and `Drop Column` (all persisted to IndexedDB with a 5-step session undo stack).
- **Visual Explorer (`src/components/charts/`)**: Responsive `ResizeObserver`-backed SVG charts with hover tooltips and empty-state guards:
  - **Histogram** (adjustable bins, mean & median reference lines)
  - **Box Plot** (optional category grouping, `1.5 × IQR` whiskers, mean diamond, outliers)
  - **Bar Chart** (Top N categories with `Count`, `Sum`, `Mean`, or `Median` aggregation)
  - **Scatter Plot** (optional OLS linear trendline with equation + $R^2$ + color grouping)
  - **Time-Series Line Chart** (raw/daily/weekly/monthly bucketing + multi-series split)
- **Correlation Heatmap & Client-Side SQL/Filter Query Engine**: Diverging Pearson heatmap (click any off-diagonal cell to jump directly to its scatter plot; toggle Full vs. Query Slice) paired with a zero-dependency SQL/filter parser (`SELECT [DISTINCT] ... FROM data WHERE ... GROUP BY ... ORDER BY ... LIMIT ... OFFSET ...`) supporting shorthand filters, aggregates, `LIKE`/`ILIKE`, `IN`, `BETWEEN`, `IS [NOT] NULL`, and typo suggestions.

### Phase 3 — Automated Insights & Optional BYOK AI Narrative
- **100% Offline Rule Engine (`src/engine/insightsEngine.ts`)**: Ranks findings with `High Impact`, `Warning`, and `Info` badges covering:
  - Strong correlations (`|r| >= 0.7`)
  - Numeric outliers via `1.5 × IQR` (exact counts and bounds)
  - High missing-value columns (`> 15%` null)
  - Constant and near-constant columns (`> 95%` single value)
  - Highly skewed distributions (`|skewness| > 1.5`)
  - Category imbalances (`>= 70%` dominant share) and exact duplicate rows
- **Pinned Insights & Persistent Analyst Notes**: Pin important insights to the top and save custom analyst notes directly into IndexedDB (`insightAnnotations` store, v2 non-destructive schema upgrade).
- **Optional Gemini API Summary (`src/components/AiInsightsModal.tsx`)**: Bring your own free Google AI Studio key to generate a narrative executive summary. Your key is stored **only in `sessionStorage`** (cleared when the tab closes), raw rows are **never transmitted**, category labels are masked by default, and the exact anonymized JSON payload is inspectable before sending.

### Phase 4 — Multi-Format Export Suite
- **Cleaned / Filtered Dataset Export**: Download full or search-filtered data as `.csv`, `.xlsx`, or `.json`.
- **Chart Export**: Save any active Visual Explorer chart or the Correlation Heatmap as high-resolution **3× `.png`** or vector **`.svg`**.
- **Full Analysis Report Export** (metadata, KPIs, summary statistics table, notable correlations, automated insights, pinned analyst notes, and workspace notes):
  - **Markdown (`.md`)** — clean GitHub-Flavored Markdown for READMEs or issues
  - **Standalone HTML (`.html`)** — self-contained offline & print-friendly styled report
  - **PDF (`.pdf`)** — multi-page landscape A4 report via `jsPDF` + `jspdf-autotable`

---

## Architecture Overview

```text
AntigravityApp/
├── .github/workflows/deploy.yml   # GitHub Pages CI/CD pipeline
├── AGENTS.md                      # Project architecture rules & constraints
├── index.html
├── package.json
├── vite.config.ts                 # Dynamic VITE_BASE_PATH for GitHub Pages
└── src/
    ├── main.tsx                   # React 19 entry point + ErrorBoundary
    ├── App.tsx                    # Top-level workspace orchestration & state
    ├── index.css                  # Tailwind v4 tokens & subtle scrollbars
    ├── types/
    │   └── dataset.ts             # Shared strict TypeScript domain types
    ├── data/
    │   └── sampleDatasets.ts      # Seeded Sales & Sensor sample datasets
    ├── engine/
    │   ├── formatters.ts          # Parsing, formatting, byte estimation, sorting
    │   ├── schemaInference.ts     # Header sanitization & automatic type detection
    │   ├── fileParser.ts          # CSV/TSV/JSON/multi-sheet XLSX ingestion
    │   ├── profiler.ts            # Statistical metrics, Pearson matrix & cleaning
    │   ├── queryEngine.ts         # Client-side SQL & shorthand filter engine
    │   ├── insightsEngine.ts      # Rule-based insights & anonymized AI payload
    │   └── exporter.ts            # CSV/XLSX/JSON, SVG/PNG & MD/HTML/PDF exports
    ├── storage/
    │   └── workspaceStore.ts      # IndexedDB (idb) v2 persistent workspace store
    └── components/
        ├── AppShell.tsx           # Header, tabs, collapsible sidebar & mobile drawer
        ├── SavedDatasetsSidebar.tsx
        ├── DataUploader.tsx
        ├── DataPreviewGrid.tsx
        ├── EdaDashboard.tsx
        ├── InsightsPanel.tsx
        ├── AiInsightsModal.tsx
        ├── ExportMenu.tsx
        ├── SchemaPanel.tsx
        ├── WorkspaceNotesPanel.tsx
        ├── ColumnTypeBadge.tsx
        ├── ErrorBoundary.tsx
        └── charts/                # Responsive SVG chart components
            ├── chartUtils.tsx
            ├── HistogramChart.tsx
            ├── BoxPlotChart.tsx
            ├── CategoryBarChart.tsx
            ├── ScatterPlotChart.tsx
            ├── TimeSeriesChart.tsx
            └── CorrelationHeatmap.tsx
```

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | React 19 + TypeScript 5.8 (strict mode) + Vite 6 |
| Styling & Icons | Tailwind CSS v4 (`@tailwindcss/vite`) + Lucide React |
| Parsing & Data Export | PapaParse (CSV/TSV) + SheetJS `xlsx` |
| Reporting | `jsPDF` + `jspdf-autotable` (PDF), standalone HTML & Markdown |
| Persistence | Browser IndexedDB via `idb` (v2 schema) |
| Visualizations | Zero-dependency responsive `ResizeObserver`-backed SVG charts |
| Deployment | Static SPA on GitHub Pages |

---

## Local Setup & Development

### Prerequisites
- Node.js **20+** (22 recommended)
- npm **10+**

### Commands

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server
npm run dev

# 3. Run strict TypeScript typechecking
npm run typecheck

# 4. Build production bundle (relative base path ./ for portable previews)
npm run build

# 5. Preview the built production bundle locally
npm run preview
```

To verify the exact GitHub Pages subpath build locally:

```bash
VITE_BASE_PATH=/AntigravityApp/ npm run build
```

---

## Deploying to GitHub Pages

This repository is pre-configured with:
- **`vite.config.ts`**: Uses `base: process.env.VITE_BASE_PATH || './'` so assets resolve cleanly both locally and on GitHub Pages project URLs (`https://<user>.github.io/<repo>/`).
- **`.github/workflows/deploy.yml`**: Builds `dist/` with `VITE_BASE_PATH: /${{ github.event.repository.name }}/` and deploys via `actions/deploy-pages@v4`.

### Steps
1. Run `npm install` locally and **commit `package-lock.json`** (required by `npm ci` in the workflow).
2. Push to the `main` branch.
3. In your GitHub repository, open **Settings → Pages**.
4. Under **Build and deployment → Source**, choose **GitHub Actions**.
5. Every push to `main` (or manual run via **Actions → Deploy to GitHub Pages**) will automatically build and publish the static SPA.

---

## Privacy & Security

- **Local-First Processing**: Parsing, profiling, querying, charting, cleaning, and exporting all execute strictly inside your browser tab.
- **No Telemetry or Backend**: Datasets, column overrides, saved views, pinned insights, and notes persist only in your browser's IndexedDB.
- **Optional BYOK Gemini Key**: If you opt into the AI Executive Summary, your API key lives solely in `sessionStorage` for the current tab, and only anonymized aggregate statistics JSON is sent directly from your browser to Google's Gemini endpoint.

---

## Future Roadmap (Optional Enhancements)

Per [AGENTS.md](./AGENTS.md), the modular `src/engine/` and `src/storage/` boundaries are ready for:
- **DuckDB-Wasm** (`@duckdb/duckdb-wasm`) for multi-million-row SQL & Parquet ingestion.
- **OPFS** (Origin Private File System) adapter for raw binary storage of very large files.
