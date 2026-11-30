(() => {
  const NAVY = '#243e5c';
  const SLATE = '#6e8eab';
  const GOLD = '#b89866';
  const EARTH = '#8d6b45';
  const SAGE = '#5f7d62';
  const TAN = '#c4a574';
  const CAT_COLORS = {
    Equipment: NAVY,
    Permits: SLATE,
    'Site Administration': EARTH,
    Transport: SAGE,
    Utilities: TAN,
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  let VIEW_DATA = null;
  const charts = {};
  const $ = (id) => document.getElementById(id);

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ghs = (v, decimals = 2) => {
    const x = Number(v || 0);
    const body = Math.abs(x).toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return (x < 0 ? '-' : '') + 'GH₵' + body;
  };
  const numFmt = (v) => Math.round(Number(v || 0)).toLocaleString('en-GB');

  function makeChart(id, cfg) {
    const canvas = $(id);
    if (!canvas) return;
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(canvas, cfg);
  }

  function renderTable(id, columns, rows) {
    const el = $(id);
    if (!rows.length) {
      el.innerHTML = '<tbody><tr><td class="note">No matching rows.</td></tr></tbody>';
      return;
    }
    const head = '<tr>' + columns.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.h)}</th>`).join('') + '</tr>';
    const body = rows.map((r) => '<tr>' + columns.map((c) => {
      const val = c.html ? c.html(r) : esc(c.f ? c.f(r) : r[c.k]);
      return `<td class="${c.num ? 'num' : ''}">${val}</td>`;
    }).join('') + '</tr>').join('');
    el.innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
  }

  function statusBadge(status) {
    const cls = status === 'Watch' ? 'watch' : (status === 'At risk' || status === 'Over' ? 'risk' : 'ok');
    return `<span class="badge ${cls}">${esc(status)}</span>`;
  }

  function renderExecutive() {
    const k = VIEW_DATA.exec_kpis;
    const rows = VIEW_DATA.exec_summary;
    const trend = VIEW_DATA.exec_monthly_trend;

    $('execSpend').textContent = ghs(k.total_spend_ghs);
    $('execBudget').textContent = ghs(k.total_budget_ghs);
    $('execBudgetNote').textContent = `${k.project_count} projects`;
    $('execPct').textContent = `${Number(k.pct_budget_used).toFixed(1)}%`;
    $('execRisk').textContent = `${k.at_risk_count} at risk · ${k.watch_count} watch`;

    const topRows = rows.slice(0, 8);
    makeChart('execPctChart', {
      type: 'bar',
      data: {
        labels: topRows.map((r) => r.project_id),
        datasets: [{
          data: topRows.map((r) => r.pct_used),
          backgroundColor: topRows.map((r) => (r.status === 'Watch' ? GOLD : (r.status === 'At risk' ? '#a6443a' : SLATE))),
          borderRadius: 4,
          barPercentage: 0.72,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => ` ${c.parsed.x}% used` } },
        },
        scales: {
          x: {
            min: 0,
            max: 100,
            ticks: { callback: (v) => `${v}%` },
            grid: { color: '#eee8de' },
            border: { display: false },
          },
          y: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    makeChart('execTrendChart', {
      type: 'bar',
      data: {
        labels: trend.map((m) => m.month_name),
        datasets: [
          {
            label: 'Monthly',
            data: trend.map((m) => m.spend_in_month_ghs),
            backgroundColor: NAVY,
            borderRadius: 3,
            yAxisID: 'y',
          },
          {
            type: 'line',
            label: 'Cumulative',
            data: trend.map((m) => m.cumulative_spend_ghs),
            borderColor: EARTH,
            backgroundColor: EARTH,
            borderWidth: 2.4,
            pointRadius: 3,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${ghs(c.parsed.y)}` } },
        },
        scales: {
          y: {
            beginAtZero: true,
            position: 'left',
            ticks: { callback: (v) => `GH₵${Math.round(v / 1000)}k` },
            grid: { color: '#eee8de' },
            border: { display: false },
          },
          y1: {
            beginAtZero: true,
            position: 'right',
            ticks: { callback: (v) => (v >= 1e6 ? `GH₵${(v / 1e6).toFixed(1)}m` : `GH₵${Math.round(v / 1000)}k`) },
            grid: { display: false },
            border: { display: false },
          },
          x: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    const p005 = VIEW_DATA.predictive.find((p) => p.project_id === 'P005') || VIEW_DATA.predictive[0];
    $('execAlertText').innerHTML = `<strong>${esc(p005.project_id)} (${p005.pct_used}% used):</strong> Burns ${ghs(p005.monthly_burn_rate_ghs)}/mo (~<strong>${p005.est_months_remaining} months</strong> left). <strong>Action:</strong> ${esc(p005.prescriptive_action)}`;

    renderTable('execProjectsTable', [
      { h: 'Project', f: (r) => `${r.project_id} ${r.project_name}` },
      { h: 'Type', k: 'project_type' },
      { h: 'Location', k: 'location' },
      { h: 'Budget', num: true, f: (r) => ghs(r.approved_budget_ghs) },
      { h: 'Spent', num: true, f: (r) => ghs(r.spent_ghs) },
      { h: '% used', num: true, f: (r) => `${Number(r.pct_used).toFixed(1)}%` },
      { h: 'Remaining', num: true, f: (r) => ghs(r.remaining_ghs) },
      { h: 'Status', html: (r) => statusBadge(r.status) },
    ], rows);
  }

  function renderFinance() {
    const matrix = VIEW_DATA.finance_category_month;
    const monthKeys = ['jan_ghs', 'feb_ghs', 'mar_ghs', 'apr_ghs', 'may_ghs', 'jun_ghs', 'jul_ghs', 'aug_ghs', 'sep_ghs', 'oct_ghs', 'nov_ghs', 'dec_ghs'];

    $('finLegend').innerHTML = matrix.map((c) => (
      `<span class="swatch" style="background:${CAT_COLORS[c.category_name] || NAVY}"></span>${esc(c.category_name)}`
    )).join(' ');

    makeChart('finStackChart', {
      type: 'bar',
      data: {
        labels: MONTHS,
        datasets: matrix.map((c) => ({
          label: c.category_name,
          data: monthKeys.map((k) => c[k]),
          backgroundColor: CAT_COLORS[c.category_name] || NAVY,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${ghs(c.parsed.y)}` } },
        },
        scales: {
          x: { stacked: true, grid: { display: false }, border: { display: false } },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: { callback: (v) => `GH₵${Math.round(v / 1000)}k` },
            grid: { color: '#eee8de' },
            border: { display: false },
          },
        },
      },
    });

    const cols = [
      { h: 'Category', k: 'category_name' },
      ...MONTHS.map((m, idx) => ({ h: m, num: true, f: (r) => numFmt(r[monthKeys[idx]]) })),
      { h: 'Total (GH₵)', num: true, f: (r) => numFmt(r.total_ghs) },
      { h: 'Share', num: true, f: (r) => `${Number(r.share_pct).toFixed(1)}%` },
    ];
    renderTable('finMatrixTable', cols, matrix);

    renderFinanceDetail();

    renderTable('finRejectsTable', [
      { h: 'Row', num: true, k: 'raw_row_no' },
      { h: 'Txn ID', k: 'transaction_id' },
      { h: 'Reason', k: 'reason' },
      { h: 'As received', k: 'as_received' },
    ], VIEW_DATA.finance_rejects);
  }

  function filteredFinanceRows() {
    const q = $('finSearch').value.trim().toLowerCase();
    const all = VIEW_DATA.finance_detail;
    if (!q) return all;
    return all.filter((r) => (
      r.transaction_id.toLowerCase().includes(q)
      || r.project_id.toLowerCase().includes(q)
      || r.project_name.toLowerCase().includes(q)
      || r.category_name.toLowerCase().includes(q)
      || r.expense_date.includes(q)
      || r.location.toLowerCase().includes(q)
    ));
  }

  function renderFinanceDetail() {
    const rows = filteredFinanceRows();
    const total = rows.reduce((acc, r) => acc + Number(r.amount_ghs), 0);
    $('finDetailSummary').textContent = `${rows.length} lines · ${ghs(total)}`;
    const shown = rows.slice(0, 25);
    $('finDetailFoot').textContent = `Showing ${shown.length} of ${rows.length} lines · vw_finance_detail`;
    renderTable('finDetailTable', [
      { h: 'Transaction', k: 'transaction_id' },
      { h: 'Date', k: 'expense_date' },
      { h: 'Project', k: 'project_id' },
      { h: 'Category', k: 'category_name' },
      { h: 'Amount', num: true, f: (r) => ghs(r.amount_ghs) },
    ], shown);
  }

  function exportFinanceCsv() {
    const rows = filteredFinanceRows();
    const header = ['transaction_id', 'expense_date', 'project_id', 'project_name', 'category_name', 'amount_ghs'];
    const lines = [header.join(',')].concat(rows.map((r) => (
      [r.transaction_id, r.expense_date, r.project_id, `"${r.project_name}"`, `"${r.category_name}"`, r.amount_ghs].join(',')
    )));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rockshell_expense_detail.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function initPmSelect() {
    const sel = $('pmProjectSelect');
    const projects = VIEW_DATA.exec_summary.slice().sort((a, b) => a.project_id.localeCompare(b.project_id));
    sel.innerHTML = projects.map((p) => `<option value="${esc(p.project_id)}">${esc(p.project_id)} ${esc(p.project_name)} (${p.location})</option>`).join('');
    if (projects.some((p) => p.project_id === 'P005')) sel.value = 'P005';
  }

  function renderProjectManager() {
    const code = $('pmProjectSelect').value || 'P005';
    const summary = VIEW_DATA.exec_summary.find((p) => p.project_id === code);
    const pred = VIEW_DATA.predictive.find((p) => p.project_id === code);
    const txnsDesc = VIEW_DATA.pm_rows.filter((r) => r.project_code === code);
    const txnsAsc = txnsDesc.slice().reverse();

    $('pmSpent').textContent = ghs(summary.spent_ghs);
    $('pmBurnNote').textContent = `${summary.expense_lines} lines · ${ghs(pred.monthly_burn_rate_ghs)}/mo`;
    $('pmRemaining').textContent = ghs(summary.remaining_ghs);
    $('pmRunwayNote').textContent = `~${pred.est_months_remaining} months runway`;
    $('pmPctUsed').textContent = `${Number(summary.pct_used).toFixed(1)}%`;
    $('pmStatusPill').innerHTML = statusBadge(summary.status);
    $('pmActionNote').textContent = pred.prescriptive_action;
    $('pmSqlFoot').textContent = `Filter: project_code = '${code}' · vw_pm_project`;

    makeChart('pmRunningChart', {
      type: 'line',
      data: {
        labels: txnsAsc.map((r) => r.expense_date),
        datasets: [
          {
            label: 'Running total',
            data: txnsAsc.map((r) => r.running_total_ghs),
            borderColor: NAVY,
            backgroundColor: 'rgba(36, 62, 92, 0.10)',
            fill: true,
            tension: 0.15,
            pointRadius: 2,
          },
          {
            label: 'Approved budget',
            data: txnsAsc.map(() => summary.approved_budget_ghs),
            borderColor: '#9d3a30',
            borderDash: [6, 4],
            borderWidth: 2,
            pointRadius: 0,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${ghs(c.parsed.y)}` } },
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { callback: (v) => (v >= 1e6 ? `GH₵${(v / 1e6).toFixed(1)}m` : `GH₵${Math.round(v / 1000)}k`) },
            grid: { color: '#eee8de' },
            border: { display: false },
          },
          x: {
            ticks: { maxTicksLimit: 6 },
            grid: { display: false },
            border: { display: false },
          },
        },
      },
    });

    const byCat = new Map();
    for (const r of txnsAsc) {
      byCat.set(r.category_name, (byCat.get(r.category_name) || 0) + Number(r.amount_ghs));
    }
    const catLabels = [...byCat.keys()].sort();
    makeChart('pmCatChart', {
      type: 'doughnut',
      data: {
        labels: catLabels,
        datasets: [{
          data: catLabels.map((k) => Math.round(byCat.get(k) * 100) / 100),
          backgroundColor: catLabels.map((k) => CAT_COLORS[k] || NAVY),
          borderColor: '#f7f3ed',
          borderWidth: 2,
        }],
      },
      options: {
        cutout: '56%',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 13, padding: 12, font: { size: 13 } } },
          tooltip: { callbacks: { label: (c) => ` ${c.label}: ${ghs(c.parsed)}` } },
        },
      },
    });

    renderTable('pmRecentTable', [
      { h: 'Date', k: 'expense_date' },
      { h: 'Transaction', k: 'transaction_id' },
      { h: 'Category', k: 'category_name' },
      { h: 'Amount', num: true, f: (r) => ghs(r.amount_ghs) },
      { h: 'Running total', num: true, f: (r) => ghs(r.running_total_ghs) },
      { h: 'Remaining', num: true, f: (r) => ghs(r.remaining_ghs) },
    ], txnsDesc.slice(0, 15));
  }

  async function refreshOlap() {
    const params = new URLSearchParams({
      location: $('olapLocation').value,
      project_type: $('olapType').value,
      category: $('olapCategory').value,
      quarter: $('olapQuarter').value,
      granularity: $('olapGranularity').value,
      group_by: $('olapGroupBy').value,
    });
    const r = await fetch(`/api/olap?${params.toString()}`);
    const data = await r.json();
    if (!r.ok) return;

    $('olapSummaryLine').textContent = `${data.summary.expense_lines} lines · ${data.summary.project_count} project(s) · ${ghs(data.summary.actual_cost_ghs)}`;

    makeChart('olapTimeChart', {
      type: 'bar',
      data: {
        labels: data.timeSeries.map((t) => t.time_bucket),
        datasets: [{
          data: data.timeSeries.map((t) => t.actual_cost_ghs),
          backgroundColor: NAVY,
          borderRadius: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${ghs(c.parsed.y)}` } } },
        scales: {
          y: { beginAtZero: true, ticks: { callback: (v) => `GH₵${Math.round(v / 1000)}k` }, grid: { color: '#eee8de' }, border: { display: false } },
          x: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    makeChart('olapDimChart', {
      type: 'bar',
      data: {
        labels: data.breakdown.map((b) => b.group_label),
        datasets: [{
          data: data.breakdown.map((b) => b.actual_cost_ghs),
          backgroundColor: SLATE,
          borderRadius: 4,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => ` ${ghs(c.parsed.x)}` } } },
        scales: {
          x: { beginAtZero: true, ticks: { callback: (v) => `GH₵${Math.round(v / 1000)}k` }, grid: { color: '#eee8de' }, border: { display: false } },
          y: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    renderTable('olapTxnTable', [
      { h: 'Txn ID', k: 'transaction_id' },
      { h: 'Date', k: 'expense_date' },
      { h: 'Qtr', num: true, f: (x) => `Q${x.quarter}` },
      { h: 'Project', f: (x) => `${x.project_id} (${x.location})` },
      { h: 'Type', k: 'project_type' },
      { h: 'Category', k: 'category_name' },
      { h: 'Amount', num: true, f: (x) => ghs(x.amount_ghs) },
    ], data.transactions);
  }

  function renderPredictiveTable() {
    renderTable('predictiveTable', [
      { h: 'Project', f: (r) => `${r.project_id} ${r.project_name}` },
      { h: '% Used', num: true, f: (r) => `${Number(r.pct_used).toFixed(1)}%` },
      { h: 'Burn / mo', num: true, f: (r) => ghs(r.monthly_burn_rate_ghs) },
      { h: 'Runway', num: true, f: (r) => `${r.est_months_remaining} mo` },
      { h: 'Top driver', f: (r) => `${r.top_category} (${ghs(r.top_category_spend_ghs)})` },
      { h: 'Status', html: (r) => statusBadge(r.risk) },
      { h: 'Action', k: 'prescriptive_action' },
    ], VIEW_DATA.predictive);
  }

  function switchTab(name) {
    document.querySelectorAll('.tab').forEach((btn) => {
      const active = btn.dataset.tab === name;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${name}`);
    });
    if (name === 'olap') refreshOlap();
  }

  async function loadAll(forceRefresh = false) {
    $('error').classList.add('hidden');
    $('loading').classList.remove('hidden');
    try {
      const r = await fetch(forceRefresh ? '/api/views?refresh=1' : '/api/views');
      const data = await r.json();
      if (!r.ok || data.error) throw new Error(data.detail || data.error || `HTTP ${r.status}`);
      VIEW_DATA = data;
      $('loading').classList.add('hidden');

      const ts = new Date(data.generated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
      $('statusText').textContent = data._source === 'live'
        ? 'Connected to live Supabase · rockshell'
        : 'Connected to warehouse · rockshell';
      $('syncText').textContent = `Synced: ${ts}`;

      initPmSelect();
      renderExecutive();
      renderFinance();
      renderProjectManager();
      renderPredictiveTable();
      switchTab('exec');

      $('footer').textContent = `${data._source === 'live' ? 'Live Supabase' : 'Local warehouse'} · ${data.table_counts.fact_project_cost} expenses · ${data.table_counts.dim_project} projects · Synthetic data`;
    } catch (e) {
      $('loading').classList.add('hidden');
      $('error').textContent = `Failed to load warehouse views: ${e.message}`;
      $('error').classList.remove('hidden');
    }
  }

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  $('refreshBtn').addEventListener('click', () => loadAll(true));
  $('finSearch').addEventListener('input', renderFinanceDetail);
  $('exportCsvBtn').addEventListener('click', exportFinanceCsv);
  $('pmProjectSelect').addEventListener('change', renderProjectManager);

  ['olapLocation', 'olapType', 'olapCategory', 'olapQuarter', 'olapGranularity', 'olapGroupBy'].forEach((id) => {
    $(id).addEventListener('change', refreshOlap);
  });

  document.querySelectorAll('.olap-presets [data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      $('olapLocation').value = '';
      $('olapType').value = '';
      $('olapCategory').value = '';
      $('olapQuarter').value = '';
      $('olapGranularity').value = 'month';
      $('olapGroupBy').value = 'project';
      if (p === 'accra') {
        $('olapLocation').value = 'Accra';
      } else if (p === 'takoradi_q3') {
        $('olapLocation').value = 'Takoradi';
        $('olapType').value = 'Infrastructure';
        $('olapCategory').value = 'Equipment';
        $('olapQuarter').value = '3';
      } else if (p === 'rollup_q') {
        $('olapGranularity').value = 'quarter';
        $('olapGroupBy').value = 'project_type';
      }
      refreshOlap();
    });
  });

  Chart.defaults.font.family = '"Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif';
  Chart.defaults.font.size = 13;
  Chart.defaults.color = '#524b40';
  loadAll();
})();
