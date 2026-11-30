-- =====================================================================
-- 07  OLAP OPERATIONS + PREDICTIVE & PRESCRIPTIVE ANALYTICS QUERIES
--     Run any query individually in Supabase SQL Editor during defense.
-- =====================================================================

-- 1. OLAP ROLL-UP: Time hierarchy (Year -> Quarter -> Month)
select d.year,
       d.quarter,
       d.month,
       count(f.cost_key)                 as expense_lines,
       round(sum(f.actual_cost_ghs), 2)  as total_spend_ghs
from rockshell.fact_project_cost f
join rockshell.dim_date d on d.date_key = f.date_key
group by rollup (d.year, d.quarter, d.month)
order by d.year nulls last, d.quarter nulls last, d.month nulls last;

-- 2. OLAP CUBE: Multidimensional summary across Location x Project Type x Category
select coalesce(p.location, 'ALL LOCATIONS')          as location,
       coalesce(p.project_type, 'ALL TYPES')          as project_type,
       coalesce(c.category_name, 'ALL CATEGORIES')    as category_name,
       count(f.cost_key)                              as expense_lines,
       round(sum(f.actual_cost_ghs), 2)               as total_spend_ghs
from rockshell.fact_project_cost f
join rockshell.dim_project p       on p.project_key = f.project_key
join rockshell.dim_cost_category c on c.category_key = f.category_key
group by cube (p.location, p.project_type, c.category_name)
order by grouping(p.location), grouping(p.project_type), grouping(c.category_name), total_spend_ghs desc;

-- 3. OLAP SLICE: Single dimension filter (e.g., Accra projects only)
select p.project_id, p.project_name, p.project_type,
       count(f.cost_key) as expense_lines,
       round(sum(f.actual_cost_ghs), 2) as actual_cost_ghs
from rockshell.fact_project_cost f
join rockshell.dim_project p on p.project_key = f.project_key
where p.location = 'Accra'
group by p.project_key, p.project_id, p.project_name, p.project_type
order by actual_cost_ghs desc;

-- 4. OLAP DICE: Multi-dimension filter (Takoradi + Infrastructure + Q3 + Equipment)
select d.full_date, f.transaction_id, p.project_id, p.location, p.project_type,
       c.category_name, round(f.actual_cost_ghs, 2) as actual_cost_ghs
from rockshell.fact_project_cost f
join rockshell.dim_project p       on p.project_key = f.project_key
join rockshell.dim_date d          on d.date_key = f.date_key
join rockshell.dim_cost_category c on c.category_key = f.category_key
where p.location = 'Takoradi'
  and p.project_type = 'Infrastructure'
  and d.quarter = 3
  and c.category_name = 'Equipment'
order by d.full_date;

-- 5. PREDICTIVE + PRESCRIPTIVE: Monthly burn rate, months to budget exhaustion, and action
with project_burn as (
  select p.project_id,
         p.project_name,
         p.project_type,
         p.location,
         p.approved_budget_ghs,
         coalesce(sum(f.actual_cost_ghs), 0) as spent_ghs,
         p.approved_budget_ghs - coalesce(sum(f.actual_cost_ghs), 0) as remaining_ghs,
         count(distinct d.month) as active_months,
         round(coalesce(sum(f.actual_cost_ghs), 0) / nullif(count(distinct d.month), 0), 2) as monthly_burn_rate_ghs
  from rockshell.dim_project p
  left join rockshell.fact_project_cost f on f.project_key = p.project_key
  left join rockshell.dim_date d          on d.date_key = f.date_key
  group by p.project_key, p.project_id, p.project_name, p.project_type, p.location, p.approved_budget_ghs
)
select project_id,
       project_name,
       round(approved_budget_ghs, 2) as budget_ghs,
       round(spent_ghs, 2)           as spent_ghs,
       round(100.0 * spent_ghs / nullif(approved_budget_ghs, 0), 1) as pct_used,
       monthly_burn_rate_ghs,
       round(remaining_ghs / nullif(monthly_burn_rate_ghs, 0), 1) as est_months_remaining,
       case
         when (100.0 * spent_ghs / nullif(approved_budget_ghs, 0)) >= 75
           then 'WATCH: Freeze non-essential Equipment/Utility approvals and audit top category invoices'
         when (100.0 * spent_ghs / nullif(approved_budget_ghs, 0)) >= 30
           then 'MONITOR: Review monthly burn pace against project schedule'
         else 'ON TRACK: Continue standard monthly budget tracking'
       end as prescriptive_action
from project_burn
order by pct_used desc;
