import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const RAW_CSV_PATH = join(ROOT, 'SQL_New', '1_Raw', 'Rockshell_Raw_Expenses_for_import.csv');

const PROJECTS = [
  [1, 'P001', 'Rockshell Project 01', 'Residential', 'Kumasi', 1303851.00],
  [2, 'P002', 'Rockshell Project 02', 'Infrastructure', 'Accra', 718261.00],
  [3, 'P003', 'Rockshell Project 03', 'Infrastructure', 'Takoradi', 1450763.00],
  [4, 'P004', 'Rockshell Project 04', 'Infrastructure', 'Takoradi', 1480023.00],
  [5, 'P005', 'Rockshell Project 05', 'Commercial', 'Tema', 255315.00],
  [6, 'P006', 'Rockshell Project 06', 'Infrastructure', 'Accra', 482231.00],
  [7, 'P007', 'Rockshell Project 07', 'Commercial', 'Accra', 1192994.00],
  [8, 'P008', 'Rockshell Project 08', 'Residential', 'Takoradi', 908994.00],
  [9, 'P009', 'Rockshell Project 09', 'Residential', 'Takoradi', 777461.00],
  [10, 'P010', 'Rockshell Project 10', 'Commercial', 'Kumasi', 1039251.00],
  [11, 'P011', 'Rockshell Project 11', 'Infrastructure', 'Accra', 963859.00],
  [12, 'P012', 'Rockshell Project 12', 'Residential', 'Kumasi', 853144.00],
];

const CATEGORIES = [
  [1, 'CAT01', 'Equipment'],
  [2, 'CAT02', 'Transport'],
  [3, 'CAT03', 'Utilities'],
  [4, 'CAT04', 'Site Administration'],
  [5, 'CAT05', 'Permits'],
];

const PROJECT_ALIAS = {
  'PROJ 01': 'P001', 'PROJECT 1': 'P001',
  'PROJ 02': 'P002', 'PROJECT 2': 'P002',
  'PROJ 03': 'P003', 'PROJECT 3': 'P003',
  'PROJ 04': 'P004', 'PROJECT 4': 'P004',
  'PROJ 05': 'P005', 'PROJECT 5': 'P005',
  'PROJ 06': 'P006', 'PROJECT 6': 'P006',
  'PROJ 07': 'P007', 'PROJECT 7': 'P007',
  'PROJ 08': 'P008', 'PROJECT 8': 'P008',
  'PROJ 09': 'P009', 'PROJECT 9': 'P009',
  'PROJ 10': 'P010', 'PROJECT 10': 'P010',
  'PROJ 11': 'P011', 'PROJECT 11': 'P011',
  'PROJ 12': 'P012', 'PROJECT 12': 'P012',
};

const CATEGORY_ALIAS = {
  'EQUIPMENT HIRE': 'CAT01', 'EQUIP.': 'CAT01',
  'FUEL/TRANSPORT': 'CAT02', 'TRANSPORTATION': 'CAT02',
  'UTILITY': 'CAT03', 'UTILITIES (ECG/WATER)': 'CAT03',
  'SITE ADMIN': 'CAT04', 'SITE ADMIN.': 'CAT04', 'ADMIN': 'CAT04',
  'PERMIT': 'CAT05', 'PERMITS & FEES': 'CAT05',
};

const MONTHS = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function parseRawCsv(csvText) {
  const lines = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.length > 0);
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

function normalizeDateText(rawText) {
  const t = rawText.trim();
  let y, m, d;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    [y, m, d] = t.split('-').map(Number);
  } else if (/^\d{4}\.\d{2}\.\d{2}$/.test(t)) {
    [y, m, d] = t.split('.').map(Number);
  } else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(t)) {
    const parts = t.split('/').map(Number);
    d = parts[0]; m = parts[1]; y = parts[2];
  } else if (/^\d{1,2}-[A-Za-z]{3}-\d{2}$/.test(t)) {
    const [dd, mon, yy] = t.split('-');
    const mm = MONTHS[mon.toUpperCase()];
    if (!mm) return { text: t, iso: null };
    y = 2000 + Number(yy);
    m = mm;
    d = Number(dd);
  } else {
    return { text: t, iso: null };
  }

  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    return { text: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, iso: null };
  }
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { text: iso, iso };
}

function createWarehouse() {
  const db = new DatabaseSync(':memory:');

  db.exec(`
    create table dim_project (
      project_key integer primary key,
      project_id text unique not null,
      project_name text not null,
      project_type text not null,
      location text not null,
      approved_budget_ghs real not null
    );
    create table dim_cost_category (
      category_key integer primary key,
      category_id text unique not null,
      category_name text not null
    );
    create table dim_date (
      date_key integer primary key,
      full_date text unique not null,
      day integer not null,
      month integer not null,
      quarter integer not null,
      year integer not null
    );
    create table fact_project_cost (
      cost_key integer primary key,
      transaction_id text unique not null,
      project_key integer not null references dim_project(project_key),
      date_key integer not null references dim_date(date_key),
      category_key integer not null references dim_cost_category(category_key),
      actual_cost_ghs real not null
    );
    create table stg_expenses (
      raw_row_no integer primary key,
      transaction_id text,
      expense_date text,
      project text,
      category text,
      amount text,
      entered_by text
    );
    create table etl_rejections (
      raw_row_no integer primary key,
      transaction_id text not null,
      reason text not null,
      as_received text not null
    );
  `);

  const insProj = db.prepare('insert into dim_project values (?, ?, ?, ?, ?, ?)');
  const projectByCode = new Map();
  const projectByName = new Map();
  for (const p of PROJECTS) {
    insProj.run(...p);
    projectByCode.set(p[1], p[0]);
    projectByName.set(p[2].toUpperCase(), p[0]);
  }

  const insCat = db.prepare('insert into dim_cost_category values (?, ?, ?)');
  const catByCode = new Map();
  const catByName = new Map();
  for (const c of CATEGORIES) {
    insCat.run(...c);
    catByCode.set(c[1], c[0]);
    catByName.set(c[2].toUpperCase(), c[0]);
  }

  const insDate = db.prepare('insert into dim_date values (?, ?, ?, ?, ?, ?)');
  const dateMap = new Map();
  const start = new Date(Date.UTC(2025, 0, 1));
  for (let i = 0; i < 365; i += 1) {
    const dt = new Date(start.getTime() + i * 86400_000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const key = Number(`${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`);
    const q = Math.ceil(m / 3);
    insDate.run(key, iso, d, m, q, y);
    dateMap.set(iso, key);
  }

  const rawRows = parseRawCsv(readFileSync(RAW_CSV_PATH, 'utf8'));
  const insStg = db.prepare('insert into stg_expenses values (?, ?, ?, ?, ?, ?, ?)');
  const insFact = db.prepare('insert into fact_project_cost values (?, ?, ?, ?, ?, ?)');
  const insRej = db.prepare('insert into etl_rejections values (?, ?, ?, ?)');

  const seenIds = new Set();
  const cleanSamples = [];
  let fixedCount = 0;
  let costKey = 0;

  for (const row of rawRows) {
    const rawRowNo = Number(row.raw_row_no);
    const rawId = row.transaction_id ?? '';
    const rawDate = row.expense_date ?? '';
    const rawProj = row.project ?? '';
    const rawCat = row.category ?? '';
    const rawAmt = row.amount ?? '';
    const rawEnteredBy = row.entered_by ?? '';

    insStg.run(rawRowNo, rawId, rawDate, rawProj, rawCat, rawAmt, rawEnteredBy);

    const tid = rawId.trim().toUpperCase();
    const dateParsed = normalizeDateText(rawDate);
    const projText = rawProj.trim().replace(/\s+/g, ' ').toUpperCase();
    const catText = rawCat.trim().replace(/\s+/g, ' ').toUpperCase();
    const amtText = rawAmt.replace(/(GH₵|GHS|GHC|₵|,|\s)/gi, '');

    const projCode = projectByCode.has(projText)
      ? projText
      : (projectByName.has(projText)
          ? PROJECTS[projectByName.get(projText) - 1][1]
          : (PROJECT_ALIAS[projText] || projText));
    const catCode = catByCode.has(catText)
      ? catText
      : (catByName.has(catText)
          ? CATEGORIES[catByName.get(catText) - 1][1]
          : (CATEGORY_ALIAS[catText] || catText));

    const projectKey = projectByCode.get(projCode) || null;
    const categoryKey = catByCode.get(catCode) || null;
    const dateKey = dateParsed.iso ? (dateMap.get(dateParsed.iso) || null) : null;
    const numVal = amtText !== '' && /^-?\d+(\.\d+)?$/.test(amtText) ? Math.round(Number(amtText) * 100) / 100 : null;

    const fixedCols = [];
    if (rawId !== tid) fixedCols.push('id');
    if (rawDate !== dateParsed.text) fixedCols.push('date');
    if (rawProj !== projCode) fixedCols.push('project');
    if (rawCat !== catCode) fixedCols.push('category');
    if (rawAmt !== amtText) fixedCols.push('amount');
    if (fixedCols.length > 0) fixedCount += 1;

    let reason = null;
    if (!tid) reason = 'missing transaction id';
    else if (seenIds.has(tid)) reason = 'duplicate transaction id in this batch';
    else if (!dateParsed.iso) reason = `invalid date: ${dateParsed.text}`;
    else if (!dateKey) reason = `date outside calendar dimension: ${dateParsed.text}`;
    else if (!projectKey) reason = `unknown project code: ${projCode}`;
    else if (!categoryKey) reason = `unknown cost category: ${catCode}`;
    else if (amtText === '') reason = 'missing amount';
    else if (numVal === null) reason = `amount is not a number: ${amtText}`;
    else if (numVal <= 0) reason = `amount must be greater than zero: ${Number(numVal).toFixed(2)}`;
    else if (numVal >= 1e12) reason = `amount too large: ${amtText}`;

    const asReceived = `[${rawId}] [${rawDate}] [${rawProj}] [${rawCat}] [${rawAmt}]`;

    if (reason) {
      insRej.run(rawRowNo, rawId.trim() || '(blank)', reason, asReceived);
      continue;
    }

    seenIds.add(tid);
    costKey += 1;
    insFact.run(costKey, tid, projectKey, dateKey, categoryKey, numVal);

    if (cleanSamples.length < 6 && fixedCols.length >= 2) {
      cleanSamples.push({
        raw_row_no: rawRowNo,
        raw: { transaction_id: rawId, expense_date: rawDate, project: rawProj, category: rawCat, amount: rawAmt },
        clean: { transaction_id: tid, expense_date: dateParsed.iso, project_id: projCode, category_id: catCode, amount_ghs: numVal },
        fixed_columns: fixedCols.join(', '),
      });
    }
  }

  db.exec(`
    create view vw_exec_summary as
    with spend as (
      select project_key,
             round(sum(actual_cost_ghs), 2) as spent_ghs,
             count(*) as expense_lines
      from fact_project_cost
      group by project_key
    )
    select p.project_id,
           p.project_name,
           p.project_type,
           p.location,
           round(p.approved_budget_ghs, 2) as approved_budget_ghs,
           coalesce(s.spent_ghs, 0.0) as spent_ghs,
           round(100.0 * coalesce(s.spent_ghs, 0.0) / nullif(p.approved_budget_ghs, 0), 1) as pct_used,
           round(p.approved_budget_ghs - coalesce(s.spent_ghs, 0.0), 2) as remaining_ghs,
           coalesce(s.expense_lines, 0) as expense_lines,
           case
             when (100.0 * coalesce(s.spent_ghs, 0.0) / nullif(p.approved_budget_ghs, 0)) > 100 then 'Over'
             when (100.0 * coalesce(s.spent_ghs, 0.0) / nullif(p.approved_budget_ghs, 0)) > 80 then 'At risk'
             when (100.0 * coalesce(s.spent_ghs, 0.0) / nullif(p.approved_budget_ghs, 0)) >= 50 then 'Watch'
             else 'On track'
           end as status
    from dim_project p
    left join spend s on s.project_key = p.project_key
    order by pct_used desc;

    create view vw_exec_kpis as
    select round(sum(spent_ghs), 2) as total_spend_ghs,
           round(sum(approved_budget_ghs), 2) as total_budget_ghs,
           round(100.0 * sum(spent_ghs) / nullif(sum(approved_budget_ghs), 0), 1) as pct_budget_used,
           count(*) as project_count,
           sum(case when status in ('At risk', 'Over') then 1 else 0 end) as at_risk_count,
           sum(case when status = 'Watch' then 1 else 0 end) as watch_count,
           sum(case when status = 'On track' then 1 else 0 end) as on_track_count
    from vw_exec_summary;

    create view vw_exec_monthly_trend as
    with m as (
      select d.year, d.month,
             case d.month
               when 1 then 'Jan' when 2 then 'Feb' when 3 then 'Mar' when 4 then 'Apr'
               when 5 then 'May' when 6 then 'Jun' when 7 then 'Jul' when 8 then 'Aug'
               when 9 then 'Sep' when 10 then 'Oct' when 11 then 'Nov' when 12 then 'Dec'
             end as month_name,
             count(*) as expense_lines,
             round(sum(f.actual_cost_ghs), 2) as spend_in_month_ghs
      from fact_project_cost f
      join dim_date d on d.date_key = f.date_key
      group by d.year, d.month
    )
    select year, month, month_name, expense_lines, spend_in_month_ghs,
           round(sum(spend_in_month_ghs) over (order by year, month), 2) as cumulative_spend_ghs
    from m
    order by year, month;

    create view vw_finance_category_month as
    with totals as (
      select round(sum(actual_cost_ghs), 2) as grand_total from fact_project_cost
    )
    select c.category_id,
           c.category_name,
           round(sum(case when d.month = 1 then f.actual_cost_ghs else 0 end), 2) as jan_ghs,
           round(sum(case when d.month = 2 then f.actual_cost_ghs else 0 end), 2) as feb_ghs,
           round(sum(case when d.month = 3 then f.actual_cost_ghs else 0 end), 2) as mar_ghs,
           round(sum(case when d.month = 4 then f.actual_cost_ghs else 0 end), 2) as apr_ghs,
           round(sum(case when d.month = 5 then f.actual_cost_ghs else 0 end), 2) as may_ghs,
           round(sum(case when d.month = 6 then f.actual_cost_ghs else 0 end), 2) as jun_ghs,
           round(sum(case when d.month = 7 then f.actual_cost_ghs else 0 end), 2) as jul_ghs,
           round(sum(case when d.month = 8 then f.actual_cost_ghs else 0 end), 2) as aug_ghs,
           round(sum(case when d.month = 9 then f.actual_cost_ghs else 0 end), 2) as sep_ghs,
           round(sum(case when d.month = 10 then f.actual_cost_ghs else 0 end), 2) as oct_ghs,
           round(sum(case when d.month = 11 then f.actual_cost_ghs else 0 end), 2) as nov_ghs,
           round(sum(case when d.month = 12 then f.actual_cost_ghs else 0 end), 2) as dec_ghs,
           round(sum(f.actual_cost_ghs), 2) as total_ghs,
           round(100.0 * sum(f.actual_cost_ghs) / (select grand_total from totals), 1) as share_pct
    from fact_project_cost f
    join dim_cost_category c on c.category_key = f.category_key
    join dim_date d on d.date_key = f.date_key
    group by c.category_key, c.category_id, c.category_name
    order by c.category_name;

    create view vw_finance_detail as
    select f.transaction_id,
           d.full_date as expense_date,
           d.quarter,
           d.month,
           p.project_id,
           p.project_name,
           p.project_type,
           p.location,
           c.category_id,
           c.category_name,
           round(f.actual_cost_ghs, 2) as amount_ghs
    from fact_project_cost f
    join dim_date d on d.date_key = f.date_key
    join dim_project p on p.project_key = f.project_key
    join dim_cost_category c on c.category_key = f.category_key
    order by d.full_date desc, f.transaction_id desc;

    create view vw_finance_rejects as
    select raw_row_no, transaction_id, reason, as_received
    from etl_rejections
    order by raw_row_no;

    create view vw_pm_project as
    select p.project_id as project_code,
           p.project_name,
           p.project_type,
           p.location,
           round(p.approved_budget_ghs, 2) as approved_budget_ghs,
           d.full_date as expense_date,
           f.transaction_id,
           c.category_name,
           round(f.actual_cost_ghs, 2) as amount_ghs,
           round(sum(f.actual_cost_ghs) over (
             partition by p.project_key
             order by d.full_date, f.transaction_id
           ), 2) as running_total_ghs,
           round(p.approved_budget_ghs - sum(f.actual_cost_ghs) over (
             partition by p.project_key
             order by d.full_date, f.transaction_id
           ), 2) as remaining_ghs
    from fact_project_cost f
    join dim_project p on p.project_key = f.project_key
    join dim_date d on d.date_key = f.date_key
    join dim_cost_category c on c.category_key = f.category_key
    order by p.project_id, d.full_date desc, f.transaction_id desc;
  `);

  function getRoleViewsPayload() {
    const execKpis = db.prepare('select * from vw_exec_kpis').get();
    const execSummary = db.prepare('select * from vw_exec_summary').all();
    const execMonthly = db.prepare('select * from vw_exec_monthly_trend').all();
    const financeCategoryMonth = db.prepare('select * from vw_finance_category_month').all();
    const financeDetail = db.prepare('select * from vw_finance_detail').all();
    const financeRejects = db.prepare('select * from vw_finance_rejects').all();
    const pmRows = db.prepare('select * from vw_pm_project').all();

    const predictive = db.prepare(`
      with stats as (
        select p.project_id,
               p.project_name,
               p.project_type,
               p.location,
               round(p.approved_budget_ghs, 2) as approved_budget_ghs,
               round(coalesce(sum(f.actual_cost_ghs), 0), 2) as spent_ghs,
               round(p.approved_budget_ghs - coalesce(sum(f.actual_cost_ghs), 0), 2) as remaining_ghs,
               count(distinct d.month) as active_months,
               count(f.cost_key) as expense_lines
        from dim_project p
        left join fact_project_cost f on f.project_key = p.project_key
        left join dim_date d on d.date_key = f.date_key
        group by p.project_key
      ),
      top_cat as (
        select p.project_id, c.category_name, round(sum(f.actual_cost_ghs), 2) as cat_spend,
               row_number() over (partition by p.project_id order by sum(f.actual_cost_ghs) desc) as rn
        from fact_project_cost f
        join dim_project p on p.project_key = f.project_key
        join dim_cost_category c on c.category_key = f.category_key
        group by p.project_id, c.category_name
      )
      select s.*,
             t.category_name as top_category,
             t.cat_spend as top_category_spend_ghs,
             round(s.spent_ghs / nullif(s.active_months, 0), 2) as monthly_burn_rate_ghs,
             round(s.remaining_ghs / nullif((s.spent_ghs / nullif(s.active_months, 0)), 0), 1) as est_months_remaining,
             round(100.0 * s.spent_ghs / nullif(s.approved_budget_ghs, 0), 1) as pct_used
      from stats s
      left join top_cat t on t.project_id = s.project_id and t.rn = 1
      order by pct_used desc
    `).all().map((row) => {
      let action;
      let risk;
      if (row.pct_used >= 75) {
        risk = 'Watch';
        action = `Freeze non-essential ${row.top_category} spend; audit invoices.`;
      } else if (row.pct_used >= 30) {
        risk = 'Monitor';
        action = `Monitor ${row.top_category} monthly pace.`;
      } else {
        risk = 'On track';
        action = `Standard monthly tracking.`;
      }
      return { ...row, risk, prescriptive_action: action };
    });

    const strategicCube = db.prepare(`
      select d.year,
             d.quarter,
             d.month,
             p.project_id,
             p.project_name,
             p.project_type,
             p.location,
             round(p.approved_budget_ghs, 2) as approved_budget_ghs,
             c.category_id,
             c.category_name,
             round(sum(f.actual_cost_ghs), 2) as spend_ghs,
             count(*) as expense_count
      from fact_project_cost f
      join dim_project p on p.project_key = f.project_key
      join dim_date d on d.date_key = f.date_key
      join dim_cost_category c on c.category_key = f.category_key
      group by d.year, d.quarter, d.month, p.project_key, c.category_key
      order by d.year, d.month, p.project_id, c.category_name
    `).all();

    const tableCounts = {
      dim_project: db.prepare('select count(*) as c from dim_project').get().c,
      dim_date: db.prepare('select count(*) as c from dim_date').get().c,
      dim_cost_category: db.prepare('select count(*) as c from dim_cost_category').get().c,
      fact_project_cost: db.prepare('select count(*) as c from fact_project_cost').get().c,
      stg_expenses: db.prepare('select count(*) as c from stg_expenses').get().c,
    };

    return {
      _source: 'warehouse_sqlite',
      generated_at: new Date().toISOString(),
      schema: 'rockshell',
      etl: {
        raw_staged: tableCounts.stg_expenses,
        cleaned_rows: fixedCount,
        accepted_loaded: tableCounts.fact_project_cost,
        rejected_count: financeRejects.length,
        samples: cleanSamples,
      },
      table_counts: tableCounts,
      exec_kpis: execKpis,
      exec_summary: execSummary,
      exec_monthly_trend: execMonthly,
      finance_category_month: financeCategoryMonth,
      finance_detail: financeDetail,
      finance_rejects: financeRejects,
      pm_rows: pmRows,
      predictive,
      strategic_cube: strategicCube,
      strategic_projects: execSummary,
    };
  }

  function queryOlap({ location = '', projectType = '', category = '', quarter = '', granularity = 'month', groupBy = 'project' }) {
    const where = [];
    const params = [];
    if (location) { where.push('p.location = ?'); params.push(location); }
    if (projectType) { where.push('p.project_type = ?'); params.push(projectType); }
    if (category) { where.push('c.category_name = ?'); params.push(category); }
    if (quarter) { where.push('d.quarter = ?'); params.push(Number(quarter)); }
    const whereSql = where.length ? `where ${where.join(' and ')}` : '';

    let timeExpr = `d.year || '-' || printf('%02d', d.month)`;
    let timeOrder = 'time_bucket asc';
    if (granularity === 'year') {
      timeExpr = `cast(d.year as text)`;
    } else if (granularity === 'quarter') {
      timeExpr = `d.year || '-Q' || d.quarter`;
    } else if (granularity === 'day') {
      timeExpr = `d.full_date`;
      timeOrder = 'time_bucket desc';
    }

    const timeSeries = db.prepare(`
      select ${timeExpr} as time_bucket,
             count(*) as expense_lines,
             round(sum(f.actual_cost_ghs), 2) as actual_cost_ghs
      from fact_project_cost f
      join dim_project p on p.project_key = f.project_key
      join dim_date d on d.date_key = f.date_key
      join dim_cost_category c on c.category_key = f.category_key
      ${whereSql}
      group by time_bucket
      order by ${timeOrder}
    `).all(...params);

    let dimCol = `p.project_id || ' ' || p.project_name`;
    let dimKey = 'p.project_id';
    if (groupBy === 'project_type') {
      dimCol = 'p.project_type';
      dimKey = 'p.project_type';
    } else if (groupBy === 'location') {
      dimCol = 'p.location';
      dimKey = 'p.location';
    } else if (groupBy === 'category') {
      dimCol = 'c.category_name';
      dimKey = 'c.category_name';
    }

    const breakdown = db.prepare(`
      select ${dimKey} as group_key,
             ${dimCol} as group_label,
             count(*) as expense_lines,
             round(sum(f.actual_cost_ghs), 2) as actual_cost_ghs
      from fact_project_cost f
      join dim_project p on p.project_key = f.project_key
      join dim_date d on d.date_key = f.date_key
      join dim_cost_category c on c.category_key = f.category_key
      ${whereSql}
      group by group_key, group_label
      order by actual_cost_ghs desc
    `).all(...params);

    const summary = db.prepare(`
      select count(*) as expense_lines,
             round(coalesce(sum(f.actual_cost_ghs), 0), 2) as actual_cost_ghs,
             count(distinct p.project_key) as project_count
      from fact_project_cost f
      join dim_project p on p.project_key = f.project_key
      join dim_date d on d.date_key = f.date_key
      join dim_cost_category c on c.category_key = f.category_key
      ${whereSql}
    `).get(...params);

    const transactions = db.prepare(`
      select f.transaction_id, d.full_date as expense_date, d.quarter,
             p.project_id, p.project_name, p.project_type, p.location,
             c.category_name, round(f.actual_cost_ghs, 2) as amount_ghs
      from fact_project_cost f
      join dim_project p on p.project_key = f.project_key
      join dim_date d on d.date_key = f.date_key
      join dim_cost_category c on c.category_key = f.category_key
      ${whereSql}
      order by d.full_date desc, f.transaction_id desc
      limit 100
    `).all(...params);

    return { summary, timeSeries, breakdown, transactions };
  }

  function runReadOnlySql(rawSql) {
    if (typeof rawSql !== 'string') throw new Error('SQL query must be text');
    let sql = rawSql.trim().replace(/;+\s*$/, '').trim();
    if (!sql) throw new Error('Enter a SELECT or WITH query to run');
    if (sql.includes(';')) throw new Error('Run one SQL statement at a time');

    // Strip leading SQL line comments for prefix validation
    const stripped = sql.replace(/^(--[^\n]*\n\s*)*/g, '').trim();
    if (!/^(select|with)\b/i.test(stripped)) {
      throw new Error('Only read-only SELECT / WITH queries are permitted in the query runner');
    }

    const forbidden = /\b(insert|update|delete|drop|alter|create|attach|detach|pragma|vacuum|replace|reindex|load_extension)\b/i;
    if (forbidden.test(stripped)) {
      throw new Error('Write or DDL keywords are not allowed in the read-only query runner');
    }

    // Allow users to write rockshell.table_name just like in Supabase PostgreSQL
    const normalized = sql.replace(/\brockhsell\.|\brockshell\./gi, '');
    const t0 = performance.now();
    const stmt = db.prepare(normalized);
    const allRows = stmt.all();
    const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
    const rows = allRows.slice(0, 500);
    const columns = rows.length ? Object.keys(rows[0]) : [];
    return { columns, rows, totalRows: allRows.length, truncated: allRows.length > 500, elapsedMs };
  }

  return {
    getRoleViewsPayload,
    queryOlap,
    runReadOnlySql,
  };
}

export const warehouse = createWarehouse();
