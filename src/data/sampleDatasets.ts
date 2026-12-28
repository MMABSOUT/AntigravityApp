import type { DataRow, LoadedDataset } from '../types/dataset';
import { buildLoadedDataset } from '../engine/fileParser';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function pick<T>(rand: () => number, items: T[]): T {
  return items[Math.floor(rand() * items.length)];
}

export interface SampleDatasetSpec {
  key: 'sales' | 'sensors';
  title: string;
  subtitle: string;
  rowCount: number;
  columnCount: number;
  tags: string[];
  build: () => LoadedDataset;
}

function buildSalesPerformanceDataset(): LoadedDataset {
  const rand = createSeededRandom(202601);
  const headers = [
    'order_id',
    'order_date',
    'region',
    'customer_segment',
    'category',
    'product',
    'sales_rep',
    'units_sold',
    'unit_price',
    'discount_pct',
    'revenue',
    'returned',
  ];

  const regions = ['North America', 'EMEA', 'APAC', 'LATAM'];
  const segments = ['Enterprise', 'Mid-Market', 'SMB', 'Self-Serve'];
  const catalog: Array<{ category: string; product: string; basePrice: number }> = [
    { category: 'Analytics', product: 'Pulse BI Suite', basePrice: 1290 },
    { category: 'Analytics', product: 'Stream Query Pack', basePrice: 740 },
    { category: 'Infrastructure', product: 'Edge Compute Node', basePrice: 2150 },
    { category: 'Infrastructure', product: 'Cold Archive Vault', basePrice: 480 },
    { category: 'Security', product: 'Zero-Trust Gateway', basePrice: 1620 },
    { category: 'Security', product: 'Audit Trail Pro', basePrice: 890 },
    { category: 'Collaboration', product: 'Team Notebook Seat', basePrice: 185 },
    { category: 'Collaboration', product: 'Workflow Studio', basePrice: 640 },
  ];
  const reps = [
    'Amira Benali',
    'Lucas Meyer',
    'Sofia Alvarez',
    'Kenji Sato',
    'Nadia Okafor',
    'Liam Brooks',
    'Claire Dupont',
    'David Kim',
  ];

  const startMs = Date.UTC(2026, 0, 2);
  const rows: DataRow[] = [];

  for (let i = 0; i < 200; i++) {
    const item = pick(rand, catalog);
    const dayOffset = Math.floor(rand() * 350);
    const orderDate = new Date(startMs + dayOffset * 86400000).toISOString().slice(0, 10);
    const units = Math.max(1, Math.floor(rand() * 18) + (item.basePrice < 500 ? 4 : 0));
    const priceJitter = 1 + (rand() - 0.5) * 0.08;
    const unitPrice = Math.round(item.basePrice * priceJitter * 100) / 100;
    const discountRoll = rand();
    // Leave ~7% missing discount_pct to demonstrate null diagnostics
    const discountPct =
      discountRoll < 0.07 ? null : discountRoll < 0.45 ? 0 : Math.round((rand() * 20) / 2.5) * 2.5;
    const appliedDiscount = discountPct ?? 0;
    const revenue = Math.round(units * unitPrice * (1 - appliedDiscount / 100) * 100) / 100;
    const returned = rand() < 0.085;

    rows.push({
      order_id: `ORD-${String(10001 + i)}`,
      order_date: orderDate,
      region: pick(rand, regions),
      customer_segment: pick(rand, segments),
      category: item.category,
      product: item.product,
      sales_rep: pick(rand, reps),
      units_sold: units,
      unit_price: unitPrice,
      discount_pct: discountPct,
      revenue,
      returned,
    });
  }

  return buildLoadedDataset({
    name: 'Sales Performance (2026)',
    sourceFileName: 'sales_performance_2026.sample.csv',
    format: 'sample',
    headers,
    rows,
    isSample: true,
  });
}

function buildSensorMetricsDataset(): LoadedDataset {
  const rand = createSeededRandom(984211);
  const headers = [
    'timestamp',
    'device_id',
    'facility',
    'zone',
    'temperature_c',
    'vibration_mm_s',
    'pressure_bar',
    'power_kw',
    'rpm',
    'status',
    'anomaly_flag',
  ];

  const facilities = ['Casablanca-Plant-A', 'Lyon-Hub-B', 'Austin-Line-C'];
  const zones = ['Intake', 'Turbine-1', 'Turbine-2', 'Cooling', 'Packaging'];
  const devices = Array.from({ length: 12 }, (_, idx) => `SNS-${String(idx + 1).padStart(3, '0')}`);

  const baseMs = Date.UTC(2026, 10, 1, 6, 0, 0);
  const rows: DataRow[] = [];

  for (let i = 0; i < 220; i++) {
    const timestamp = new Date(baseMs + i * 30 * 60 * 1000).toISOString();
    const isAnomaly = rand() < 0.1;
    const missingTemp = rand() < 0.045;
    const missingVib = rand() < 0.035;

    const temperatureC = missingTemp
      ? null
      : Math.round((48 + rand() * 14 + (isAnomaly ? 18 + rand() * 11 : 0)) * 10) / 10;
    const vibration = missingVib
      ? null
      : Math.round((1.4 + rand() * 1.6 + (isAnomaly ? 3.2 + rand() * 2.5 : 0)) * 100) / 100;
    const pressure = Math.round((6.2 + rand() * 1.3 + (isAnomaly ? 1.8 : 0)) * 100) / 100;
    const powerKw = Math.round((112 + rand() * 34 + (isAnomaly ? 28 : 0)) * 10) / 10;
    const rpm = Math.round(1450 + rand() * 310 + (isAnomaly ? 240 : 0));
    const status = isAnomaly
      ? rand() < 0.45
        ? 'critical'
        : 'warning'
      : rand() < 0.08
        ? 'maintenance'
        : 'nominal';

    rows.push({
      timestamp,
      device_id: pick(rand, devices),
      facility: pick(rand, facilities),
      zone: pick(rand, zones),
      temperature_c: temperatureC,
      vibration_mm_s: vibration,
      pressure_bar: pressure,
      power_kw: powerKw,
      rpm,
      status,
      anomaly_flag: isAnomaly,
    });
  }

  return buildLoadedDataset({
    name: 'Sensor & Operations Metrics',
    sourceFileName: 'sensor_operations_metrics.sample.csv',
    format: 'sample',
    headers,
    rows,
    isSample: true,
  });
}

export const SAMPLE_DATASETS: SampleDatasetSpec[] = [
  {
    key: 'sales',
    title: 'Sales Performance',
    subtitle: '2026 regional B2B orders with revenue, discounts, returns, and product categories.',
    rowCount: 200,
    columnCount: 12,
    tags: ['Numeric', 'Date', 'Boolean', 'Categorical'],
    build: buildSalesPerformanceDataset,
  },
  {
    key: 'sensors',
    title: 'Sensor & Operations Metrics',
    subtitle: 'Half-hourly industrial telemetry with temperature, vibration, pressure, and anomaly flags.',
    rowCount: 220,
    columnCount: 11,
    tags: ['Time Series', 'Anomalies', 'Telemetry'],
    build: buildSensorMetricsDataset,
  },
];
