-- =====================================================================
-- 04  QUALITY CHECKS on the loaded star schema. Every row should say PASS.
-- =====================================================================
with checks as (
  select 1 as n, 'dim_project rows'  as check_name, (select count(*) from rockshell.dim_project)::numeric as actual, 12::numeric as expected
  union all select 2, 'dim_date rows (every day of 2025)', (select count(*) from rockshell.dim_date), 365
  union all select 3, 'dim_cost_category rows',           (select count(*) from rockshell.dim_cost_category), 5
  union all select 4, 'fact_project_cost rows',           (select count(*) from rockshell.fact_project_cost), 400
  union all select 5, 'facts with unknown project (orphans)',
            (select count(*) from rockshell.fact_project_cost f where not exists (select 1 from rockshell.dim_project p where p.project_key = f.project_key)), 0
  union all select 6, 'facts with unknown date (orphans)',
            (select count(*) from rockshell.fact_project_cost f where not exists (select 1 from rockshell.dim_date d where d.date_key = f.date_key)), 0
  union all select 7, 'facts with unknown category (orphans)',
            (select count(*) from rockshell.fact_project_cost f where not exists (select 1 from rockshell.dim_cost_category c where c.category_key = f.category_key)), 0
  union all select 8, 'duplicate transaction ids',
            (select count(*) - count(distinct transaction_id) from rockshell.fact_project_cost), 0
  union all select 9, 'zero or negative expenses',
            (select count(*) from rockshell.fact_project_cost where actual_cost_ghs <= 0), 0
  union all select 10, 'total spend: by project = by category = fact total',
            (select case when (select sum(actual_cost_ghs) from rockshell.fact_project_cost)
                            = (select sum(t) from (select sum(actual_cost_ghs) t from rockshell.fact_project_cost group by project_key) x)
                         and (select sum(actual_cost_ghs) from rockshell.fact_project_cost)
                            = (select sum(t) from (select sum(actual_cost_ghs) t from rockshell.fact_project_cost group by category_key) y)
                         then 1 else 0 end), 1
)
select check_name, actual, expected, case when actual = expected then 'PASS' else 'FAIL' end as status
from checks order by n;
