(() => {
  const NAVY = '#1e3a5f';
  const SLATE = '#5c7fa3';
  const MUTED_BAR = '#cbd5e1';
  const AMBER = '#b45309';
  const CRIMSON = '#b91c1c';
  const CAT_COLORS = {
    Utilities: '#1e3a5f',
    Equipment: '#3b5b82',
    Permits: '#5c7fa3',
    'Site Administration': '#7c96b2',
    Transport: '#9fb3c8',
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const CATEGORY_ACTIONS = {
    Utilities: 'Primary cost driver: audit site ECG/water tariffs and peak usage.',
    Equipment: 'Consolidate plant hire contracts across regional sites.',
    Permits: 'Standardize municipal permit scheduling to avoid rush fees.',
    'Site Administration': 'Benchmark overhead cost per active site month.',
    Transport: 'Optimize bulk haulage and fuel routing between cities.',
  };

  let RAW = null;
  let activeTab = 'overview';
  let timeGranularity = 'quarter';
  const charts = {};
  const $ = (id) => document.getElementById(id);

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
  const ghs = (v, decimals = 2) => {
    const x = Number(v || 0);
    const body = Math.abs(x).toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return (x < 0 ? '-' : '') + 'GH₵' + body;
  };
  const ghsCompact = (v) => {
    const x = Number(v || 0);
    if (Math.abs(x) >= 1e6) return `GH₵${(x / 1e6).toFixed(2)}m`;
    if (Math.abs(x) >= 1e3) return `GH₵${Math.round(x / 1e3)}k`;
    return `GH₵${Math.round(x)}`;
  };

  function statusForPct(pct) {
    if (pct > 100) return 'Over Budget';
    if (pct > 80) return 'At Risk';
    if (pct >= 50) return 'Watch';
    return 'On Track';
  }

  function statusHtml(status) {
    const cls = status === 'Watch' ? 'status-watch' : (status === 'At Risk' || status === 'Over Budget' ? 'status-risk' : 'status-ok');
    return `<span class="status-text ${cls}">${esc(status)}</span>`;
  }

  function makeChart(id, cfg) {
    const canvas = $(id);
    if (!canvas) return;
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(canvas, cfg);
  }

  function renderTable(id, columns, rows) {
    const el = $(id);
    if (!el) return;
    if (!rows.length) {
      el.innerHTML = '<tbody><tr><td class="kpi-note">No records match the selected portfolio filters.</td></tr></tbody>';
      return;
    }
    const head = '<tr>' + columns.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.h)}</th>`).join('') + '</tr>';
    const body = rows.map((r) => '<tr>' + columns.map((c) => {
      const val = c.html ? c.html(r) : esc(c.f ? c.f(r) : r[c.k]);
      return `<td class="${c.num ? 'num' : ''}">${val}</td>`;
    }).join('') + '</tr>').join('');
    el.innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
  }

  function getFilters() {
    return {
      quarter: $('filterQuarter').value,
      location: $('filterLocation').value,
      projectType: $('filterType').value,
    };
  }

  function computeFilteredModel() {
    const { quarter, location, projectType } = getFilters();
    const isUnfiltered = !quarter && !location && !projectType;

    const matchingProjects = RAW.projects.filter((p) => (
      (!location || p.location === location)
      && (!projectType || p.project_type === projectType)
    ));

    const cubeRows = RAW.cube.filter((r) => (
      (!quarter || String(r.quarter) === quarter)
      && (!location || r.location === location)
      && (!projectType || r.project_type === projectType)
    ));

    let projects;
    if (isUnfiltered) {
      projects = RAW.projects.map((p) => ({
        ...p,
        avg_cost: p.expense_lines ? round2(p.spent_ghs / p.expense_lines) : 0,
        status: statusForPct(p.pct_used),
      }));
    } else {
      const spendMap = new Map();
      const countMap = new Map();
      for (const r of cubeRows) {
        spendMap.set(r.project_id, (spendMap.get(r.project_id) || 0) + Number(r.spend_ghs));
        countMap.set(r.project_id, (countMap.get(r.project_id) || 0) + Number(r.expense_count));
      }
      projects = matchingProjects.map((p) => {
        const spent = round2(spendMap.get(p.project_id) || 0);
        const lines = countMap.get(p.project_id) || 0;
        const budget = Number(p.approved_budget_ghs);
        const pct = budget > 0 ? Math.round((1000 * spent) / budget) / 10 : 0;
        return {
          ...p,
          spent_ghs: spent,
          remaining_ghs: round2(budget - spent),
          pct_used: pct,
          expense_lines: lines,
          avg_cost: lines ? round2(spent / lines) : 0,
          status: statusForPct(pct),
        };
      }).sort((a, b) => b.pct_used - a.pct_used);
    }

    const totalBudget = isUnfiltered
      ? Number(RAW.kpis.total_budget_ghs)
      : round2(projects.reduce((acc, p) => acc + Number(p.approved_budget_ghs), 0));
    const totalSpend = isUnfiltered
      ? Number(RAW.kpis.total_spend_ghs)
      : round2(projects.reduce((acc, p) => acc + Number(p.spent_ghs), 0));
    const remaining = round2(totalBudget - totalSpend);
    const pctUsed = totalBudget > 0 ? Math.round((1000 * totalSpend) / totalBudget) / 10 : 0;
    const totalLines = cubeRows.reduce((acc, r) => acc + Number(r.expense_count), 0);

    // Location aggregation
    const locMap = new Map();
    for (const p of projects) {
      const cur = locMap.get(p.location) || { location: p.location, project_count: 0, budget_ghs: 0, spent_ghs: 0, lines: 0 };
      cur.project_count += 1;
      cur.budget_ghs = round2(cur.budget_ghs + Number(p.approved_budget_ghs));
      cur.spent_ghs = round2(cur.spent_ghs + Number(p.spent_ghs));
      cur.lines += Number(p.expense_lines || 0);
      locMap.set(p.location, cur);
    }
    const byLocation = [...locMap.values()].map((r) => ({
      ...r,
      remaining_ghs: round2(r.budget_ghs - r.spent_ghs),
      pct_used: r.budget_ghs > 0 ? Math.round((1000 * r.spent_ghs) / r.budget_ghs) / 10 : 0,
      share_pct: totalSpend > 0 ? Math.round((1000 * r.spent_ghs) / totalSpend) / 10 : 0,
    })).sort((a, b) => b.spent_ghs - a.spent_ghs);

    // Type aggregation
    const typeMap = new Map();
    for (const p of projects) {
      const cur = typeMap.get(p.project_type) || { project_type: p.project_type, project_count: 0, budget_ghs: 0, spent_ghs: 0 };
      cur.project_count += 1;
      cur.budget_ghs = round2(cur.budget_ghs + Number(p.approved_budget_ghs));
      cur.spent_ghs = round2(cur.spent_ghs + Number(p.spent_ghs));
      typeMap.set(p.project_type, cur);
    }
    const byType = [...typeMap.values()].map((r) => ({
      ...r,
      remaining_ghs: round2(r.budget_ghs - r.spent_ghs),
      pct_used: r.budget_ghs > 0 ? Math.round((1000 * r.spent_ghs) / r.budget_ghs) / 10 : 0,
      avg_per_project: r.project_count > 0 ? round2(r.spent_ghs / r.project_count) : 0,
      share_pct: totalSpend > 0 ? Math.round((1000 * r.spent_ghs) / totalSpend) / 10 : 0,
    })).sort((a, b) => b.spent_ghs - a.spent_ghs);

    // Monthly & Quarterly aggregation
    let monthly;
    if (isUnfiltered && Array.isArray(RAW.monthly) && RAW.monthly.length === 12) {
      monthly = RAW.monthly.map((m) => ({
        month: m.month,
        quarter: Math.ceil(m.month / 3),
        label: m.month_name || MONTHS[m.month - 1],
        spend_ghs: Number(m.spend_in_month_ghs),
        cumulative_ghs: Number(m.cumulative_spend_ghs),
        lines: Number(m.expense_lines || 0),
      }));
    } else {
      const mMap = new Map();
      for (const r of cubeRows) {
        mMap.set(r.month, {
          spend_ghs: round2((mMap.get(r.month)?.spend_ghs || 0) + Number(r.spend_ghs)),
          lines: (mMap.get(r.month)?.lines || 0) + Number(r.expense_count),
        });
      }
      const allowedMonths = quarter
        ? [1, 2, 3].map((offset) => (Number(quarter) - 1) * 3 + offset)
        : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
      let cum = 0;
      monthly = allowedMonths.map((m) => {
        const entry = mMap.get(m) || { spend_ghs: 0, lines: 0 };
        cum = round2(cum + entry.spend_ghs);
        return {
          month: m,
          quarter: Math.ceil(m / 3),
          label: MONTHS[m - 1],
          spend_ghs: entry.spend_ghs,
          cumulative_ghs: cum,
          lines: entry.lines,
        };
      });
    }

    const qMap = new Map();
    for (const m of monthly) {
      const cur = qMap.get(m.quarter) || { quarter: m.quarter, label: `Q${m.quarter} 2025`, spend_ghs: 0, lines: 0 };
      cur.spend_ghs = round2(cur.spend_ghs + m.spend_ghs);
      cur.lines += m.lines;
      qMap.set(m.quarter, cur);
    }
    let qCum = 0;
    const quarterly = [...qMap.values()].sort((a, b) => a.quarter - b.quarter).map((q) => {
      qCum = round2(qCum + q.spend_ghs);
      return { ...q, cumulative_ghs: qCum };
    });

    // Category aggregation
    let categories;
    if (isUnfiltered && Array.isArray(RAW.categories) && RAW.categories.length) {
      categories = RAW.categories.map((c) => ({
        category_name: c.category_name,
        spend_ghs: Number(c.actual_cost_ghs),
        share_pct: Number(c.pct_of_total),
        lines: Number(c.expense_lines || 0),
        avg_cost: c.expense_lines ? round2(Number(c.actual_cost_ghs) / Number(c.expense_lines)) : 0,
        action: CATEGORY_ACTIONS[c.category_name] || 'Review supplier agreements.',
      })).sort((a, b) => b.spend_ghs - a.spend_ghs);
    } else {
      const catMap = new Map();
      for (const r of cubeRows) {
        const cur = catMap.get(r.category_name) || { category_name: r.category_name, spend_ghs: 0, lines: 0 };
        cur.spend_ghs = round2(cur.spend_ghs + Number(r.spend_ghs));
        cur.lines += Number(r.expense_count);
        catMap.set(r.category_name, cur);
      }
      categories = [...catMap.values()].map((c) => ({
        ...c,
        share_pct: totalSpend > 0 ? Math.round((1000 * c.spend_ghs) / totalSpend) / 10 : 0,
        avg_cost: c.lines > 0 ? round2(c.spend_ghs / c.lines) : 0,
        action: CATEGORY_ACTIONS[c.category_name] || 'Review supplier agreements.',
      })).sort((a, b) => b.spend_ghs - a.spend_ghs);
    }

    return {
      isUnfiltered,
      quarter,
      location,
      projectType,
      totalBudget,
      totalSpend,
      remaining,
      pctUsed,
      totalLines,
      projects,
      byLocation,
      byType,
      monthly,
      quarterly,
      categories,
    };
  }

  function renderAll() {
    const model = computeFilteredModel();
    const { isUnfiltered, quarter, location, projectType, projects } = model;

    // Update toolbar status
    $('resetFiltersBtn').classList.toggle('hidden', isUnfiltered);
    const parts = [];
    parts.push(quarter ? `Q${quarter} 2025` : 'Full Year 2025');
    if (location) parts.push(location);
    if (projectType) parts.push(projectType);
    parts.push(`${projects.length} project${projects.length === 1 ? '' : 's'}`);
    $('scopeSummary').textContent = parts.join(' · ');

    // TAB 1: PORTFOLIO OVERVIEW
    $('kpiBudget').textContent = ghs(model.totalBudget);
    $('kpiBudgetNote').textContent = `${projects.length} active project${projects.length === 1 ? '' : 's'} (annual allocation)`;
    $('kpiSpend').textContent = ghs(model.totalSpend);
    $('kpiSpendNote').textContent = quarter ? `Q${quarter} expenditure · ${model.totalLines} items` : `2025 expenditure · ${model.totalLines} items`;
    $('kpiPct').textContent = `${model.pctUsed.toFixed(1)}%`;
    $('kpiRemainingNote').textContent = `${ghs(model.remaining)} remaining`;

    const riskCount = projects.filter((p) => p.status === 'At Risk' || p.status === 'Over Budget').length;
    const watchCount = projects.filter((p) => p.status === 'Watch').length;
    const topWatch = projects.find((p) => p.status === 'Watch' || p.status === 'At Risk' || p.status === 'Over Budget');
    $('kpiRisk').textContent = topWatch
      ? `${riskCount} At Risk · ${watchCount} Watch (${topWatch.project_id})`
      : `${riskCount} At Risk · ${watchCount} Watch`;

    makeChart('chartProjectPct', {
      type: 'bar',
      data: {
        labels: projects.map((p) => `${p.project_id} · ${p.location}`),
        datasets: [{
          label: 'Budget Used %',
          data: projects.map((p) => p.pct_used),
          backgroundColor: projects.map((p) => (
            p.status === 'Watch' ? AMBER : (p.status === 'At Risk' || p.status === 'Over Budget' ? CRIMSON : SLATE)
          )),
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
          tooltip: {
            callbacks: {
              label: (c) => ` ${c.parsed.x}% of approved budget (${ghs(projects[c.dataIndex].spent_ghs)})`,
            },
          },
        },
        scales: {
          x: {
            min: 0,
            max: Math.max(100, ...projects.map((p) => Math.ceil(p.pct_used / 10) * 10)),
            ticks: { callback: (v) => `${v}%` },
            grid: { color: '#eef2f6' },
            border: { display: false },
          },
          y: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    makeChart('chartBudgetVsActual', {
      type: 'bar',
      data: {
        labels: projects.map((p) => p.project_id),
        datasets: [
          {
            label: 'Approved Budget',
            data: projects.map((p) => p.approved_budget_ghs),
            backgroundColor: MUTED_BAR,
            borderRadius: 3,
          },
          {
            label: 'Actual Expenditure',
            data: projects.map((p) => p.spent_ghs),
            backgroundColor: NAVY,
            borderRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', align: 'end', labels: { boxWidth: 12, padding: 14 } },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${ghs(c.parsed.y)}` } },
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { callback: (v) => ghsCompact(v) },
            grid: { color: '#eef2f6' },
            border: { display: false },
          },
          x: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    renderTable('tableProjects', [
      { h: 'Project', f: (r) => r.project_name },
      { h: 'Type', k: 'project_type' },
      { h: 'Location', k: 'location' },
      { h: 'Approved Budget', num: true, f: (r) => ghs(r.approved_budget_ghs) },
      { h: 'Expenditure', num: true, f: (r) => ghs(r.spent_ghs) },
      { h: 'Remaining', num: true, f: (r) => ghs(r.remaining_ghs) },
      { h: 'Utilization', num: true, f: (r) => `${Number(r.pct_used).toFixed(1)}%` },
      { h: 'Avg Cost', num: true, f: (r) => ghs(r.avg_cost) },
      { h: 'Status', html: (r) => statusHtml(r.status) },
    ], projects);

    // TAB 2: LOCATION & PROJECT TYPE
    const topLoc = model.byLocation[0];
    const highestUtilLoc = model.byLocation.slice().sort((a, b) => b.pct_used - a.pct_used)[0];
    const topType = model.byType[0];
    const highestUtilType = model.byType.slice().sort((a, b) => b.pct_used - a.pct_used)[0];
    if (topLoc && topType) {
      $('segmentTakeaway').textContent =
        `${topLoc.location} accounts for the largest regional expenditure (${ghs(topLoc.spent_ghs)}, ${topLoc.share_pct}% of spend), while ${highestUtilLoc.location} shows the highest budget utilization (${highestUtilLoc.pct_used}%). By project type, ${topType.project_type} represents ${topType.share_pct}% of spend, while ${highestUtilType.project_type} has the highest utilization at ${highestUtilType.pct_used}%.`;
    } else {
      $('segmentTakeaway').textContent = 'No segment data matches the current filters.';
    }

    makeChart('chartLocation', {
      type: 'bar',
      data: {
        labels: model.byLocation.map((r) => r.location),
        datasets: [
          { label: 'Approved Budget', data: model.byLocation.map((r) => r.budget_ghs), backgroundColor: MUTED_BAR, borderRadius: 4 },
          { label: 'Actual Expenditure', data: model.byLocation.map((r) => r.spent_ghs), backgroundColor: NAVY, borderRadius: 4 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', align: 'end', labels: { boxWidth: 12, padding: 14 } },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${ghs(c.parsed.y)}` } },
        },
        scales: {
          y: { beginAtZero: true, ticks: { callback: (v) => ghsCompact(v) }, grid: { color: '#eef2f6' }, border: { display: false } },
          x: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    makeChart('chartType', {
      type: 'bar',
      data: {
        labels: model.byType.map((r) => r.project_type),
        datasets: [
          { label: 'Approved Budget', data: model.byType.map((r) => r.budget_ghs), backgroundColor: MUTED_BAR, borderRadius: 4 },
          { label: 'Actual Expenditure', data: model.byType.map((r) => r.spent_ghs), backgroundColor: SLATE, borderRadius: 4 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', align: 'end', labels: { boxWidth: 12, padding: 14 } },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${ghs(c.parsed.y)}` } },
        },
        scales: {
          y: { beginAtZero: true, ticks: { callback: (v) => ghsCompact(v) }, grid: { color: '#eef2f6' }, border: { display: false } },
          x: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    renderTable('tableLocation', [
      { h: 'Location', k: 'location' },
      { h: 'Projects', num: true, k: 'project_count' },
      { h: 'Budget', num: true, f: (r) => ghs(r.budget_ghs) },
      { h: 'Expenditure', num: true, f: (r) => ghs(r.spent_ghs) },
      { h: 'Utilization', num: true, f: (r) => `${r.pct_used.toFixed(1)}%` },
      { h: 'Spend Share', num: true, f: (r) => `${r.share_pct.toFixed(1)}%` },
    ], model.byLocation);

    renderTable('tableType', [
      { h: 'Project Type', k: 'project_type' },
      { h: 'Projects', num: true, k: 'project_count' },
      { h: 'Budget', num: true, f: (r) => ghs(r.budget_ghs) },
      { h: 'Expenditure', num: true, f: (r) => ghs(r.spent_ghs) },
      { h: 'Avg / Project', num: true, f: (r) => ghs(r.avg_per_project) },
      { h: 'Utilization', num: true, f: (r) => `${r.pct_used.toFixed(1)}%` },
    ], model.byType);

    // TAB 3: TRENDS & COST DRIVERS
    const series = timeGranularity === 'quarter' ? model.quarterly : model.monthly;
    $('trendSub').textContent = timeGranularity === 'quarter'
      ? 'Quarterly roll-up showing spend pace and cumulative expenditure'
      : 'Monthly drill-down showing expenditure pace and cumulative build';

    makeChart('chartTimeTrend', {
      type: 'bar',
      data: {
        labels: series.map((s) => s.label),
        datasets: [
          {
            label: timeGranularity === 'quarter' ? 'Quarterly Spend' : 'Monthly Spend',
            data: series.map((s) => s.spend_ghs),
            backgroundColor: NAVY,
            borderRadius: 4,
            yAxisID: 'y',
          },
          {
            type: 'line',
            label: 'Cumulative Spend',
            data: series.map((s) => s.cumulative_ghs),
            borderColor: AMBER,
            backgroundColor: AMBER,
            borderWidth: 2.5,
            pointRadius: 3.5,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', align: 'end', labels: { boxWidth: 12, padding: 14 } },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${ghs(c.parsed.y)}` } },
        },
        scales: {
          y: { beginAtZero: true, position: 'left', ticks: { callback: (v) => ghsCompact(v) }, grid: { color: '#eef2f6' }, border: { display: false } },
          y1: { beginAtZero: true, position: 'right', ticks: { callback: (v) => ghsCompact(v) }, grid: { display: false }, border: { display: false } },
          x: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    makeChart('chartCategories', {
      type: 'bar',
      data: {
        labels: model.categories.map((c) => c.category_name),
        datasets: [{
          label: 'Total Expenditure',
          data: model.categories.map((c) => c.spend_ghs),
          backgroundColor: model.categories.map((c) => CAT_COLORS[c.category_name] || SLATE),
          borderRadius: 4,
          barPercentage: 0.65,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (c) => {
                const row = model.categories[c.dataIndex];
                return ` ${ghs(c.parsed.x)} (${row.share_pct}% share)`;
              },
            },
          },
        },
        scales: {
          x: { beginAtZero: true, ticks: { callback: (v) => ghsCompact(v) }, grid: { color: '#eef2f6' }, border: { display: false } },
          y: { grid: { display: false }, border: { display: false } },
        },
      },
    });

    renderTable('tableCategories', [
      { h: 'Cost Category', k: 'category_name' },
      { h: 'Total Expenditure', num: true, f: (r) => ghs(r.spend_ghs) },
      { h: 'Share %', num: true, f: (r) => `${r.share_pct.toFixed(1)}%` },
      { h: 'Avg Cost / Item', num: true, f: (r) => ghs(r.avg_cost) },
      { h: 'Frequency', num: true, k: 'lines' },
      { h: 'Strategic Cost Focus', k: 'action' },
    ], model.categories);
  }

  function exportSummaryCsv() {
    const model = computeFilteredModel();
    const header = ['project_id', 'project_name', 'project_type', 'location', 'approved_budget_ghs', 'actual_expenditure_ghs', 'remaining_budget_ghs', 'budget_utilization_pct', 'avg_expenditure_ghs', 'portfolio_status'];
    const lines = [header.join(',')].concat(model.projects.map((r) => (
      [r.project_id, `"${r.project_name}"`, r.project_type, r.location, r.approved_budget_ghs, r.spent_ghs, r.remaining_ghs, r.pct_used, r.avg_cost, `"${r.status}"`].join(',')
    )));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rockshell_strategic_portfolio.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  function switchTab(name) {
    activeTab = name;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.dataset.tab === name;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${name}`);
    });
  }

  async function loadAll(forceRefresh = false) {
    $('error').classList.add('hidden');
    $('loading').classList.remove('hidden');
    try {
      const r = await fetch(forceRefresh ? '/api/strategic?refresh=1' : '/api/strategic');
      const data = await r.json();
      if (!r.ok || data.error) throw new Error(data.detail || data.error || `HTTP ${r.status}`);
      RAW = data;
      $('loading').classList.add('hidden');

      const ts = new Date(data.generated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
      $('statusText').textContent = data._source === 'live'
        ? 'Live Supabase warehouse · rockshell'
        : 'Local warehouse snapshot · rockshell';
      $('syncText').textContent = `Updated ${ts}`;

      renderAll();
      switchTab(activeTab);

      $('footer').textContent = `${data._source === 'live' ? 'Live Supabase' : 'Local snapshot'} · ${data.table_counts.dim_project} projects · 2025 strategic portfolio · Synthetic coursework data`;
    } catch (e) {
      $('loading').classList.add('hidden');
      $('error').textContent = `Unable to load strategic warehouse data: ${e.message}`;
      $('error').classList.remove('hidden');
    }
  }

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      timeGranularity = btn.dataset.granularity;
      document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      if (RAW) renderAll();
    });
  });

  $('refreshBtn').addEventListener('click', () => loadAll(true));
  $('filterQuarter').addEventListener('change', () => RAW && renderAll());
  $('filterLocation').addEventListener('change', () => RAW && renderAll());
  $('filterType').addEventListener('change', () => RAW && renderAll());
  $('resetFiltersBtn').addEventListener('click', () => {
    $('filterQuarter').value = '';
    $('filterLocation').value = '';
    $('filterType').value = '';
    if (RAW) renderAll();
  });
  $('exportSummaryBtn').addEventListener('click', exportSummaryCsv);

  Chart.defaults.font.family = '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
  Chart.defaults.font.size = 13;
  Chart.defaults.color = '#475569';
  loadAll();
})();
