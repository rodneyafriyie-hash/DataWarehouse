-- =====================================================================
-- 08  STRATEGIC ANALYTICAL VIEWS (Option A — Executive Decision Support)
--     Built directly on the existing 4-table star schema in schema rockshell.
--     No tables are modified. No operational transaction IDs exposed.
--     Every view uses security_invoker = true.
-- =====================================================================

-- 1. Strategic Portfolio KPIs (single-row executive summary)
create or replace view rockshell.vw_strategic_portfolio_kpis with (security_invoker = true) as
with proj_spend as (
  select p.project_key,
         p.approved_budget_ghs,
         coalesce(sum(f.actual_cost_ghs), 0) as actual_spend_ghs,
         count(f.cost_key)                   as expense_count
  from rockshell.dim_project p
  left join rockshell.fact_project_cost f on f.project_key = p.project_key
  group by p.project_key, p.approved_budget_ghs
)
select round(sum(approved_budget_ghs), 2)                                      as total_budget_ghs,
       round(sum(actual_spend_ghs), 2)                                         as total_expenditure_ghs,
       round(sum(approved_budget_ghs) - sum(actual_spend_ghs), 2)              as remaining_budget_ghs,
       round(100.0 * sum(actual_spend_ghs) / nullif(sum(approved_budget_ghs), 0), 1) as budget_utilization_pct,
       round(sum(actual_spend_ghs) / nullif(sum(expense_count), 0), 2)         as avg_cost_per_expense_ghs,
       count(*)                                                                as total_projects,
       count(*) filter (where (100.0 * actual_spend_ghs / nullif(approved_budget_ghs, 0)) > 80) as at_risk_projects,
       count(*) filter (where (100.0 * actual_spend_ghs / nullif(approved_budget_ghs, 0)) between 50 and 80) as watch_projects
from proj_spend;

-- 2. Strategic Project Portfolio Performance (budget counted once per project)
create or replace view rockshell.vw_strategic_by_project with (security_invoker = true) as
with spend as (
  select project_key,
         round(sum(actual_cost_ghs), 2) as actual_expenditure_ghs,
         round(avg(actual_cost_ghs), 2) as avg_expenditure_ghs,
         count(*)                       as expense_frequency
  from rockshell.fact_project_cost
  group by project_key
)
select p.project_name,
       p.project_type,
       p.location,
       round(p.approved_budget_ghs, 2)                                           as approved_budget_ghs,
       coalesce(s.actual_expenditure_ghs, 0.00)                                  as actual_expenditure_ghs,
       round(p.approved_budget_ghs - coalesce(s.actual_expenditure_ghs, 0), 2)   as budget_variance_ghs,
       round(100.0 * coalesce(s.actual_expenditure_ghs, 0) / nullif(p.approved_budget_ghs, 0), 1) as budget_utilization_pct,
       coalesce(s.avg_expenditure_ghs, 0.00)                                     as avg_expenditure_ghs,
       coalesce(s.expense_frequency, 0)                                          as expense_frequency,
       case
         when (100.0 * coalesce(s.actual_expenditure_ghs, 0) / nullif(p.approved_budget_ghs, 0)) > 100 then 'Over Budget'
         when (100.0 * coalesce(s.actual_expenditure_ghs, 0) / nullif(p.approved_budget_ghs, 0)) > 80  then 'At Risk'
         when (100.0 * coalesce(s.actual_expenditure_ghs, 0) / nullif(p.approved_budget_ghs, 0)) >= 50 then 'Watch'
         else 'On Track'
       end as portfolio_status
from rockshell.dim_project p
left join spend s on s.project_key = p.project_key
order by budget_utilization_pct desc;

-- 3. Strategic Performance by Geographical Location (Accra, Takoradi, Kumasi, Tema)
create or replace view rockshell.vw_strategic_by_location with (security_invoker = true) as
with proj_spend as (
  select p.project_key,
         p.location,
         p.approved_budget_ghs,
         coalesce(sum(f.actual_cost_ghs), 0) as spent_ghs,
         count(f.cost_key)                   as expense_frequency
  from rockshell.dim_project p
  left join rockshell.fact_project_cost f on f.project_key = p.project_key
  group by p.project_key, p.location, p.approved_budget_ghs
)
select location,
       count(*)                                                                as project_count,
       round(sum(approved_budget_ghs), 2)                                      as approved_budget_ghs,
       round(sum(spent_ghs), 2)                                                as actual_expenditure_ghs,
       round(sum(approved_budget_ghs) - sum(spent_ghs), 2)                     as remaining_budget_ghs,
       round(100.0 * sum(spent_ghs) / nullif(sum(approved_budget_ghs), 0), 1)  as budget_utilization_pct,
       round(100.0 * sum(spent_ghs) / nullif(sum(sum(spent_ghs)) over (), 0), 1) as share_of_total_spend_pct,
       sum(expense_frequency)                                                  as expense_frequency
from proj_spend
group by location
order by actual_expenditure_ghs desc;

-- 4. Strategic Performance by Project Type (Infrastructure, Commercial, Residential)
create or replace view rockshell.vw_strategic_by_type with (security_invoker = true) as
with proj_spend as (
  select p.project_key,
         p.project_type,
         p.approved_budget_ghs,
         coalesce(sum(f.actual_cost_ghs), 0) as spent_ghs,
         count(f.cost_key)                   as expense_frequency
  from rockshell.dim_project p
  left join rockshell.fact_project_cost f on f.project_key = p.project_key
  group by p.project_key, p.project_type, p.approved_budget_ghs
)
select project_type,
       count(*)                                                                as project_count,
       round(sum(approved_budget_ghs), 2)                                      as approved_budget_ghs,
       round(sum(spent_ghs), 2)                                                as actual_expenditure_ghs,
       round(sum(approved_budget_ghs) - sum(spent_ghs), 2)                     as remaining_budget_ghs,
       round(100.0 * sum(spent_ghs) / nullif(sum(approved_budget_ghs), 0), 1)  as budget_utilization_pct,
       round(avg(spent_ghs), 2)                                                as avg_spend_per_project_ghs,
       round(100.0 * sum(spent_ghs) / nullif(sum(sum(spent_ghs)) over (), 0), 1) as share_of_total_spend_pct
from proj_spend
group by project_type
order by actual_expenditure_ghs desc;

-- 5. Strategic Quarterly Trend (OLAP Roll-up: Day/Month -> Quarter -> Year)
create or replace view rockshell.vw_strategic_quarterly_trend with (security_invoker = true) as
with q as (
  select d.year,
         d.quarter,
         'Q' || d.quarter || ' ' || d.year as period_label,
         round(sum(f.actual_cost_ghs), 2)  as actual_expenditure_ghs,
         round(avg(f.actual_cost_ghs), 2)  as avg_expenditure_ghs,
         count(*)                          as expense_frequency
  from rockshell.fact_project_cost f
  join rockshell.dim_date d on d.date_key = f.date_key
  group by d.year, d.quarter
)
select year,
       quarter,
       period_label,
       actual_expenditure_ghs,
       avg_expenditure_ghs,
       expense_frequency,
       round(sum(actual_expenditure_ghs) over (order by year, quarter), 2) as cumulative_expenditure_ghs,
       round(100.0 * actual_expenditure_ghs / nullif(sum(actual_expenditure_ghs) over (), 0), 1) as share_of_annual_spend_pct
from q
order by year, quarter;

-- 6. Strategic Cost Drivers & Optimization (by Cost Category)
create or replace view rockshell.vw_strategic_cost_drivers with (security_invoker = true) as
select c.category_name,
       round(sum(f.actual_cost_ghs), 2)                                          as actual_expenditure_ghs,
       round(100.0 * sum(f.actual_cost_ghs) / nullif(sum(sum(f.actual_cost_ghs)) over (), 0), 1) as expenditure_share_pct,
       round(avg(f.actual_cost_ghs), 2)                                          as avg_cost_per_expense_ghs,
       count(*)                                                                  as expense_frequency
from rockshell.fact_project_cost f
join rockshell.dim_cost_category c on c.category_key = f.category_key
group by c.category_key, c.category_name
order by actual_expenditure_ghs desc;

-- Quick live demo queries
select * from rockshell.vw_strategic_portfolio_kpis;
select * from rockshell.vw_strategic_by_location;
select * from rockshell.vw_strategic_by_type;
select * from rockshell.vw_strategic_quarterly_trend;
select * from rockshell.vw_strategic_cost_drivers;
