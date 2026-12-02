import express from 'express';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adaptLedger, fetchLedger } from './pages/functions/api/ledger_adapter.js';
import { warehouse } from './db/warehouse.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, 'public');
const LEGACY_ASSETS_DIR = join(__dirname, 'pages', 'public');
const FIXTURE_PATH = join(__dirname, 'pages', 'fixtures', 'verified_rpc_payload.json');
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const CACHE_TTL_MS = 60_000;

let cachedLive = null;
let cachedLiveAt = 0;

function loadFixtureView() {
  const raw = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  const view = adaptLedger(raw);
  view._source = 'fixture';
  return view;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/health', (_req, res) => {
  res.status(200).type('text/plain').send('ok');
});

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function getLiveLedger(forceRefresh = false) {
  const baseUrl = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_KEY;
  if (!baseUrl || !key) return null;

  const now = Date.now();
  if (!forceRefresh && cachedLive && now - cachedLiveAt < CACHE_TTL_MS) {
    return cachedLive;
  }

  const view = await fetchLedger({ baseUrl, key, fetchImpl: fetch });
  view._source = 'live';
  cachedLive = view;
  cachedLiveAt = now;
  return view;
}

function statusForPct(pct) {
  if (pct > 100) return 'Over';
  if (pct > 80) return 'At risk';
  if (pct >= 50) return 'Watch';
  return 'On track';
}

app.all('/api/data', async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).type('text/plain').send('Method not allowed');
  }

  if (process.env.SUPABASE_URL && process.env.SUPABASE_KEY) {
    try {
      const view = await getLiveLedger(req.query.refresh === '1');
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.setHeader('X-Data-Source', 'live');
      return res.json(view);
    } catch (err) {
      console.warn('[AI Studio] Supabase RPC unavailable, falling back to verified fixture:', err.message);
    }
  }

  try {
    const fixtureView = loadFixtureView();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Data-Source', 'fixture');
    return res.json(fixtureView);
  } catch (err) {
    console.error('Failed to load ledger fixture:', err);
    return res.status(503).json({
      error: 'Live ledger figures are unavailable',
      detail: err.message,
    });
  }
});

app.get('/api/views', async (req, res) => {
  try {
    const payload = warehouse.getRoleViewsPayload();
    const forceRefresh = req.query.refresh === '1';

    if (process.env.SUPABASE_URL && process.env.SUPABASE_KEY) {
      payload.supabase_configured = true;
      try {
        const live = await getLiveLedger(forceRefresh);
        if (live && Array.isArray(live.projects) && live.totals) {
          const execSummary = live.projects
            .map((p) => {
              const pct = p.pct_budget_used ?? 0;
              return {
                project_id: p.project_id,
                project_name: p.project_name,
                project_type: p.project_type,
                location: p.location,
                approved_budget_ghs: p.approved_budget_ghs,
                spent_ghs: p.actual_cost_ghs,
                pct_used: pct,
                remaining_ghs: p.remaining_budget_ghs,
                expense_lines: p.expense_lines,
                status: statusForPct(pct),
              };
            })
            .sort((a, b) => b.pct_used - a.pct_used);

          let cumulative = 0;
          const execMonthly = (live.monthly || []).map((m) => {
            cumulative = Math.round((cumulative + Number(m.actual_cost_ghs || 0)) * 100) / 100;
            return {
              year: m.year || 2025,
              month: m.month,
              month_name: MONTH_SHORT[m.month - 1] || String(m.month),
              expense_lines: m.expense_lines,
              spend_in_month_ghs: m.actual_cost_ghs,
              cumulative_spend_ghs: cumulative,
            };
          });

          const liveById = new Map(execSummary.map((p) => [p.project_id, p]));
          payload.predictive = payload.predictive.map((row) => {
            const lp = liveById.get(row.project_id);
            if (!lp) return row;
            const activeMonths = row.active_months || 12;
            const burn = Math.round((lp.spent_ghs / activeMonths) * 100) / 100;
            const runway = burn > 0 ? Math.round((lp.remaining_ghs / burn) * 10) / 10 : null;
            return {
              ...row,
              approved_budget_ghs: lp.approved_budget_ghs,
              spent_ghs: lp.spent_ghs,
              remaining_ghs: lp.remaining_budget_ghs,
              pct_used: lp.pct_used,
              monthly_burn_rate_ghs: burn,
              est_months_remaining: runway,
            };
          });

          payload._source = 'live';
          payload.live_rpc = 'public.rockshell_dashboard()';
          payload.generated_at = live.generated_at || payload.generated_at;
          payload.exec_summary = execSummary;
          payload.strategic_projects = execSummary;
          payload.live_categories = Array.isArray(live.categories) ? live.categories : null;
          payload.exec_kpis = {
            total_spend_ghs: live.totals.actual_cost_ghs,
            total_budget_ghs: live.totals.approved_budget_ghs,
            pct_budget_used: live.totals.pct_budget_used,
            project_count: live.totals.project_count,
            at_risk_count: execSummary.filter((r) => r.status === 'At risk' || r.status === 'Over').length,
            watch_count: execSummary.filter((r) => r.status === 'Watch').length,
            on_track_count: execSummary.filter((r) => r.status === 'On track').length,
          };
          if (execMonthly.length) payload.exec_monthly_trend = execMonthly;
          if (live.table_counts) {
            payload.table_counts = { ...payload.table_counts, ...live.table_counts };
          }
          if (live.quality_checks) payload.quality_checks = live.quality_checks;
          res.setHeader('X-Data-Source', 'live');
        }
      } catch (err) {
        console.warn('[AI Studio] Live Supabase fetch failed for /api/views:', err.message);
        payload.live_error = err.message;
        res.setHeader('X-Data-Source', 'warehouse_sqlite');
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json(payload);
  } catch (err) {
    return res.status(500).json({ error: 'Warehouse query failed', detail: err.message });
  }
});

app.get('/api/strategic', async (req, res) => {
  try {
    const full = warehouse.getRoleViewsPayload();
    const forceRefresh = req.query.refresh === '1';

    let source = 'warehouse_sqlite';
    let generatedAt = full.generated_at;
    let kpis = full.exec_kpis;
    let projects = full.exec_summary;
    let monthly = full.exec_monthly_trend;
    let tableCounts = full.table_counts;
    let categories = full.finance_category_month.map((c) => ({
      category_id: c.category_id,
      category_name: c.category_name,
      actual_cost_ghs: c.total_ghs,
      pct_of_total: c.share_pct,
      expense_lines: full.strategic_cube
        .filter((r) => r.category_name === c.category_name)
        .reduce((acc, r) => acc + r.expense_count, 0),
    }));

    if (process.env.SUPABASE_URL && process.env.SUPABASE_KEY) {
      try {
        const live = await getLiveLedger(forceRefresh);
        if (live && Array.isArray(live.projects) && live.totals) {
          projects = live.projects
            .map((p) => {
              const pct = p.pct_budget_used ?? 0;
              return {
                project_id: p.project_id,
                project_name: p.project_name,
                project_type: p.project_type,
                location: p.location,
                approved_budget_ghs: p.approved_budget_ghs,
                spent_ghs: p.actual_cost_ghs,
                pct_used: pct,
                remaining_ghs: p.remaining_budget_ghs,
                expense_lines: p.expense_lines,
                status: statusForPct(pct),
              };
            })
            .sort((a, b) => b.pct_used - a.pct_used);

          let cumulative = 0;
          if (Array.isArray(live.monthly) && live.monthly.length) {
            monthly = live.monthly.map((m) => {
              cumulative = Math.round((cumulative + Number(m.actual_cost_ghs || 0)) * 100) / 100;
              return {
                year: m.year || 2025,
                month: m.month,
                month_name: MONTH_SHORT[m.month - 1] || String(m.month),
                expense_lines: m.expense_lines,
                spend_in_month_ghs: m.actual_cost_ghs,
                cumulative_spend_ghs: cumulative,
              };
            });
          }

          if (Array.isArray(live.categories) && live.categories.length) {
            categories = live.categories;
          }

          kpis = {
            total_spend_ghs: live.totals.actual_cost_ghs,
            total_budget_ghs: live.totals.approved_budget_ghs,
            remaining_budget_ghs: live.totals.remaining_budget_ghs,
            pct_budget_used: live.totals.pct_budget_used,
            project_count: live.totals.project_count,
            at_risk_count: projects.filter((r) => r.status === 'At risk' || r.status === 'Over').length,
            watch_count: projects.filter((r) => r.status === 'Watch').length,
            on_track_count: projects.filter((r) => r.status === 'On track').length,
          };

          if (live.table_counts) tableCounts = { ...tableCounts, ...live.table_counts };
          generatedAt = live.generated_at || generatedAt;
          source = 'live';
          res.setHeader('X-Data-Source', 'live');
        }
      } catch (err) {
        console.warn('[AI Studio] Live Supabase fetch failed for /api/strategic:', err.message);
        res.setHeader('X-Data-Source', 'warehouse_sqlite');
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      _source: source,
      generated_at: generatedAt,
      schema: 'rockshell',
      table_counts: tableCounts,
      kpis,
      projects,
      categories,
      monthly,
      cube: full.strategic_cube,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Strategic warehouse query failed', detail: err.message });
  }
});

app.get('/api/olap', (req, res) => {
  try {
    const result = warehouse.queryOlap({
      location: String(req.query.location || ''),
      projectType: String(req.query.project_type || ''),
      category: String(req.query.category || ''),
      quarter: String(req.query.quarter || ''),
      granularity: String(req.query.granularity || 'month'),
      groupBy: String(req.query.group_by || 'project'),
    });
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: 'OLAP query failed', detail: err.message });
  }
});

app.post('/api/query', (req, res) => {
  try {
    const result = warehouse.runReadOnlySql(req.body?.sql || '');
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));
app.use(express.static(LEGACY_ASSETS_DIR, { index: false }));

app.use((_req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

app.listen(PORT, HOST, () => {
  console.log(`Rockshell ledger listening on http://${HOST}:${PORT}`);
});
