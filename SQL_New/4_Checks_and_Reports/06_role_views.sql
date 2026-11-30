-- =====================================================================
-- 06  ROLE-BASED VIEWS (Executive, Finance, Project Manager)
--     Built directly on top of the existing 4-table star schema + stg_expenses.
--     No tables are modified or rebuilt. Every view uses security_invoker = true.
-- =====================================================================

-- 1. Executive Summary (one row per project; budget counted once)
create or replace view rockshell.vw_exec_summary with (security_invoker = true) as
with spend as (
  select project_key,
         round(sum(actual_cost_ghs), 2) as spent_ghs,
         count(*)                       as expense_lines
  from rockshell.fact_project_cost
  group by project_key
)
select p.project_id,
       p.project_name,
       p.project_type,
       p.location,
       round(p.approved_budget_ghs, 2) as approved_budget_ghs,
       coalesce(s.spent_ghs, 0.00)     as spent_ghs,
       round(100.0 * coalesce(s.spent_ghs, 0) / nullif(p.approved_budget_ghs, 0), 1) as pct_used,
       round(p.approved_budget_ghs - coalesce(s.spent_ghs, 0), 2) as remaining_ghs,
       coalesce(s.expense_lines, 0)    as expense_lines,
       case
         when (100.0 * coalesce(s.spent_ghs, 0) / nullif(p.approved_budget_ghs, 0)) > 100 then 'Over'
         when (100.0 * coalesce(s.spent_ghs, 0) / nullif(p.approved_budget_ghs, 0)) > 80  then 'At risk'
         when (100.0 * coalesce(s.spent_ghs, 0) / nullif(p.approved_budget_ghs, 0)) >= 50 then 'Watch'
         else 'On track'
       end as status
from rockshell.dim_project p
left join spend s on s.project_key = p.project_key
order by pct_used desc;

-- 2. Executive KPIs (single-row portfolio summary)
create or replace view rockshell.vw_exec_kpis with (security_invoker = true) as
select round(sum(spent_ghs), 2)           as total_spend_ghs,
       round(sum(approved_budget_ghs), 2) as total_budget_ghs,
       round(100.0 * sum(spent_ghs) / nullif(sum(approved_budget_ghs), 0), 1) as pct_budget_used,
       count(*)                           as project_count,
       count(*) filter (where status in ('At risk', 'Over')) as at_risk_count,
       count(*) filter (where status = 'Watch')              as watch_count,
       count(*) filter (where status = 'On track')           as on_track_count
from rockshell.vw_exec_summary;

-- 3. Executive Monthly Spend Trend (monthly + running cumulative)
create or replace view rockshell.vw_exec_monthly_trend with (security_invoker = true) as
with m as (
  select d.year,
         d.month,
         to_char(make_date(d.year, d.month, 1), 'Mon') as month_name,
         count(*)                                      as expense_lines,
         round(sum(f.actual_cost_ghs), 2)              as spend_in_month_ghs
  from rockshell.fact_project_cost f
  join rockshell.dim_date d on d.date_key = f.date_key
  group by d.year, d.month
)
select year,
       month,
       month_name,
       expense_lines,
       spend_in_month_ghs,
       round(sum(spend_in_month_ghs) over (order by year, month), 2) as cumulative_spend_ghs
from m
order by year, month;

-- 4. Finance Category x Month Cross-tab Matrix
create or replace view rockshell.vw_finance_category_month with (security_invoker = true) as
select c.category_id,
       c.category_name,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 1),  0), 2) as jan_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 2),  0), 2) as feb_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 3),  0), 2) as mar_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 4),  0), 2) as apr_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 5),  0), 2) as may_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 6),  0), 2) as jun_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 7),  0), 2) as jul_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 8),  0), 2) as aug_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 9),  0), 2) as sep_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 10), 0), 2) as oct_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 11), 0), 2) as nov_ghs,
       round(coalesce(sum(f.actual_cost_ghs) filter (where d.month = 12), 0), 2) as dec_ghs,
       round(sum(f.actual_cost_ghs), 2) as total_ghs,
       round(100.0 * sum(f.actual_cost_ghs) / nullif(sum(sum(f.actual_cost_ghs)) over (), 0), 1) as share_pct
from rockshell.fact_project_cost f
join rockshell.dim_cost_category c on c.category_key = f.category_key
join rockshell.dim_date d          on d.date_key = f.date_key
group by c.category_key, c.category_id, c.category_name
order by c.category_name;

-- 5. Finance Expense Detail (400 clean fact transactions with dimension labels)
create or replace view rockshell.vw_finance_detail with (security_invoker = true) as
select f.transaction_id,
       d.full_date    as expense_date,
       d.quarter,
       d.month,
       p.project_id,
       p.project_name,
       p.project_type,
       p.location,
       c.category_id,
       c.category_name,
       round(f.actual_cost_ghs, 2) as amount_ghs
from rockshell.fact_project_cost f
join rockshell.dim_date d          on d.date_key = f.date_key
join rockshell.dim_project p       on p.project_key = f.project_key
join rockshell.dim_cost_category c on c.category_key = f.category_key
order by d.full_date desc, f.transaction_id desc;

-- 6. Finance Rejected Raw Rows (reads stg_expenses and applies validation rules)
create or replace view rockshell.vw_finance_rejects with (security_invoker = true) as
with raw as (
  select raw_row_no::int              as raw_row_no,
         coalesce(transaction_id, '') as transaction_id,
         coalesce(expense_date, '')   as expense_date,
         coalesce(project, '')        as project,
         coalesce(category, '')       as category,
         coalesce(amount, '')         as amount
  from rockshell.stg_expenses
),
month_names (mon, mm) as (
  values ('JAN','01'), ('FEB','02'), ('MAR','03'), ('APR','04'), ('MAY','05'), ('JUN','06'),
         ('JUL','07'), ('AUG','08'), ('SEP','09'), ('OCT','10'), ('NOV','11'), ('DEC','12')
),
project_alias (alias, project_code) as (
  values ('PROJ 01','P001'), ('PROJECT 1','P001'),   ('PROJ 02','P002'), ('PROJECT 2','P002'),
         ('PROJ 03','P003'), ('PROJECT 3','P003'),   ('PROJ 04','P004'), ('PROJECT 4','P004'),
         ('PROJ 05','P005'), ('PROJECT 5','P005'),   ('PROJ 06','P006'), ('PROJECT 6','P006'),
         ('PROJ 07','P007'), ('PROJECT 7','P007'),   ('PROJ 08','P008'), ('PROJECT 8','P008'),
         ('PROJ 09','P009'), ('PROJECT 9','P009'),   ('PROJ 10','P010'), ('PROJECT 10','P010'),
         ('PROJ 11','P011'), ('PROJECT 11','P011'),  ('PROJ 12','P012'), ('PROJECT 12','P012')
),
category_alias (alias, category_code) as (
  values ('EQUIPMENT HIRE','CAT01'), ('EQUIP.','CAT01'),
         ('FUEL/TRANSPORT','CAT02'), ('TRANSPORTATION','CAT02'),
         ('UTILITY','CAT03'), ('UTILITIES (ECG/WATER)','CAT03'),
         ('SITE ADMIN','CAT04'), ('SITE ADMIN.','CAT04'), ('ADMIN','CAT04'),
         ('PERMIT','CAT05'), ('PERMITS & FEES','CAT05')
),
tidy as (
  select r.*,
         nullif(upper(trim(r.transaction_id)), '')                 as c_transaction_id,
         trim(r.expense_date)                                      as date_text,
         upper(trim(regexp_replace(r.project, '\s+', ' ', 'g')))   as project_text,
         upper(trim(regexp_replace(r.category, '\s+', ' ', 'g')))  as category_text,
         regexp_replace(r.amount, '(GH₵|GHS|GHC|₵|,|\s)', '', 'gi') as c_amount_text
  from raw r
),
dates as (
  select t.*,
         case
           when t.date_text ~ '^\d{4}-\d{2}-\d{2}$'   then t.date_text
           when t.date_text ~ '^\d{4}\.\d{2}\.\d{2}$' then replace(t.date_text, '.', '-')
           when t.date_text ~ '^\d{1,2}/\d{1,2}/\d{4}$'
                then split_part(t.date_text, '/', 3) || '-' || lpad(split_part(t.date_text, '/', 2), 2, '0')
                                                    || '-' || lpad(split_part(t.date_text, '/', 1), 2, '0')
           when t.date_text ~ '^\d{1,2}-[A-Za-z]{3}-\d{2}$' and m.mm is not null
                then '20' || split_part(t.date_text, '-', 3) || '-' || m.mm
                          || '-' || lpad(split_part(t.date_text, '-', 1), 2, '0')
           else t.date_text
         end as c_date_text
  from tidy t
  left join month_names m on m.mon = upper(split_part(t.date_text, '-', 2))
),
codes as (
  select d.*,
         coalesce(p_code.project_id, p_name.project_id, pa.project_code, d.project_text)     as project_code,
         coalesce(c_code.category_id, c_name.category_id, ca.category_code, d.category_text) as category_code
  from dates d
  left join rockshell.dim_project       p_code on p_code.project_id           = d.project_text
  left join rockshell.dim_project       p_name on upper(p_name.project_name)  = d.project_text
  left join project_alias               pa     on pa.alias                    = d.project_text
  left join rockshell.dim_cost_category c_code on c_code.category_id          = d.category_text
  left join rockshell.dim_cost_category c_name on upper(c_name.category_name) = d.category_text
  left join category_alias              ca     on ca.alias                    = d.category_text
),
clean as (
  select c.raw_row_no,
         c.transaction_id as raw_transaction_id,
         '[' || concat_ws('] [', c.transaction_id, c.expense_date, c.project, c.category, c.amount) || ']' as as_received,
         c.c_transaction_id as transaction_id,
         c.project_code, c.category_code, c.c_date_text, c.c_amount_text,
         case when pg_input_is_valid(c.c_date_text, 'date')      then c.c_date_text::date end as expense_date,
         case when pg_input_is_valid(c.c_amount_text, 'numeric') then round(c.c_amount_text::numeric, 2) end as amount_ghs,
         row_number() over (partition by c.c_transaction_id order by c.raw_row_no) as copy_no,
         p.project_key, k.category_key
  from codes c
  left join rockshell.dim_project       p on p.project_id  = c.project_code
  left join rockshell.dim_cost_category k on k.category_id = c.category_code
),
validated as (
  select s.raw_row_no,
         coalesce(nullif(s.raw_transaction_id, ''), '(blank)') as transaction_id,
         s.as_received,
         case
           when s.transaction_id is null  then 'missing transaction id'
           when s.copy_no > 1             then 'duplicate transaction id in this batch'
           when s.expense_date is null    then 'invalid date: ' || s.c_date_text
           when not exists (select 1 from rockshell.dim_date d where d.full_date = s.expense_date)
                                          then 'date outside calendar dimension: ' || s.c_date_text
           when s.project_key is null     then 'unknown project code: ' || s.project_code
           when s.category_key is null    then 'unknown cost category: ' || s.category_code
           when s.c_amount_text = ''      then 'missing amount'
           when s.amount_ghs is null      then 'amount is not a number: ' || s.c_amount_text
           when s.amount_ghs <= 0         then 'amount must be greater than zero: ' || s.c_amount_text
           when s.amount_ghs >= 1e12      then 'amount too large: ' || s.c_amount_text
         end as reason
  from clean s
)
select raw_row_no, transaction_id, reason, as_received
from validated
where reason is not null
order by raw_row_no;

-- 7. Project Manager View (per-project transactions with running total & remaining budget)
create or replace view rockshell.vw_pm_project with (security_invoker = true) as
select p.project_id    as project_code,
       p.project_name,
       p.project_type,
       p.location,
       round(p.approved_budget_ghs, 2) as approved_budget_ghs,
       d.full_date     as expense_date,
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
from rockshell.fact_project_cost f
join rockshell.dim_project p       on p.project_key = f.project_key
join rockshell.dim_date d          on d.date_key = f.date_key
join rockshell.dim_cost_category c on c.category_key = f.category_key
order by p.project_id, d.full_date desc, f.transaction_id desc;

-- Verification output for live demo
select * from rockshell.vw_exec_kpis;
select * from rockshell.vw_exec_summary;
