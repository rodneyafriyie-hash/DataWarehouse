-- =====================================================================
-- 05b  SPEND by COST CATEGORY (with share of total)
-- =====================================================================
select c.category_id, c.category_name,
       count(f.cost_key)                                       as expense_lines,
       sum(f.actual_cost_ghs)                                  as actual_cost_ghs,
       round(100 * sum(f.actual_cost_ghs) / sum(sum(f.actual_cost_ghs)) over (), 1) as pct_of_total
from rockshell.fact_project_cost f
join rockshell.dim_cost_category c on c.category_key = f.category_key
group by c.category_key, c.category_id, c.category_name
order by actual_cost_ghs desc;
