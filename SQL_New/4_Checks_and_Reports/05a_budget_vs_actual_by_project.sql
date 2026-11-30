-- =====================================================================
-- 05a  BUDGET vs ACTUAL SPEND per project
--      Expenses are summed FIRST (one row per project), then joined to the
--      project dimension, so each budget is counted exactly once.
-- =====================================================================
with spend as (
  select project_key, sum(actual_cost_ghs) as actual_cost_ghs, count(*) as expense_lines
  from rockshell.fact_project_cost
  group by project_key
)
select p.project_id, p.project_name, p.project_type, p.location,
       p.approved_budget_ghs,
       coalesce(s.actual_cost_ghs, 0)                                    as actual_cost_ghs,
       p.approved_budget_ghs - coalesce(s.actual_cost_ghs, 0)            as remaining_budget_ghs,
       round(100 * coalesce(s.actual_cost_ghs, 0) / nullif(p.approved_budget_ghs, 0), 1) as pct_budget_used,
       coalesce(s.expense_lines, 0)                                      as expense_lines
from rockshell.dim_project p
left join spend s on s.project_key = p.project_key
order by pct_budget_used desc;
