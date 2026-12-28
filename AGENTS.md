# Project Rules & Architecture (AGENTS.md)

## Tech Stack (100% Free & Serverless)
- Framework: React 19 + TypeScript + Vite (strict TypeScript enabled)
- Styling: Tailwind CSS + Lucide React icons
- Data Engine: DuckDB-Wasm (`@duckdb/duckdb-wasm`) for in-browser SQL, aggregation, and summary statistics
- Persistence: Browser IndexedDB (via `idb`) + Origin Private File System (OPFS) for saved workspaces and datasets
- Visualization: Recharts or Plotly.js (lightweight responsive charts)
- Import/Export: PapaParse (CSV/TSV), SheetJS (`xlsx`), jsPDF + `jspdf-autotable` (PDF reports)
- Deployment: Static SPA configured for GitHub Pages (`vite.config.ts` with dynamic `base` path)

## Constraints & Conventions
- Zero paid APIs, zero proprietary backends, and no external database credentials required to run.
- Keep components modular under `src/components/`, data/statistical logic under `src/engine/`, and storage under `src/storage/`.
- Every new feature must include graceful error handling for malformed files, empty columns, and mixed data types.
- Always run `npm run build` at the end of a task to verify zero TypeScript or bundling errors before finishing.
