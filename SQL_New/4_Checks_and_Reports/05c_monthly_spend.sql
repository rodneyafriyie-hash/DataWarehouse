-- =====================================================================
-- 05c  MONTHLY SPEND across all projects (uses the date dimension)
-- =====================================================================
select d.year, d.month, to_char(make_date(d.year, d.month, 1), 'Mon') as month_name,
       count(*)               as expense_lines,
       sum(f.actual_cost_ghs) as actual_cost_ghs
from rockshell.fact_project_cost f
join rockshell.dim_date d on d.date_key = f.date_key
group by d.year, d.month
order by d.year, d.month;
