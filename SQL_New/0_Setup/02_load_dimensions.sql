-- =====================================================================
-- 02  LOAD THE DIMENSIONS FIRST (projects, cost categories, calendar)
--     Dimensions must exist before facts can reference them.
--     Safe to rerun: ON CONFLICT DO NOTHING never duplicates or overwrites.
--     All data is synthetic coursework data.
-- =====================================================================
insert into rockshell.dim_project (project_key, project_id, project_name, project_type, location, approved_budget_ghs) values
  (1, 'P001', 'Rockshell Project 01', 'Residential', 'Kumasi', 1303851.00),
  (2, 'P002', 'Rockshell Project 02', 'Infrastructure', 'Accra', 718261.00),
  (3, 'P003', 'Rockshell Project 03', 'Infrastructure', 'Takoradi', 1450763.00),
  (4, 'P004', 'Rockshell Project 04', 'Infrastructure', 'Takoradi', 1480023.00),
  (5, 'P005', 'Rockshell Project 05', 'Commercial', 'Tema', 255315.00),
  (6, 'P006', 'Rockshell Project 06', 'Infrastructure', 'Accra', 482231.00),
  (7, 'P007', 'Rockshell Project 07', 'Commercial', 'Accra', 1192994.00),
  (8, 'P008', 'Rockshell Project 08', 'Residential', 'Takoradi', 908994.00),
  (9, 'P009', 'Rockshell Project 09', 'Residential', 'Takoradi', 777461.00),
  (10, 'P010', 'Rockshell Project 10', 'Commercial', 'Kumasi', 1039251.00),
  (11, 'P011', 'Rockshell Project 11', 'Infrastructure', 'Accra', 963859.00),
  (12, 'P012', 'Rockshell Project 12', 'Residential', 'Kumasi', 853144.00)
on conflict (project_key) do nothing;

insert into rockshell.dim_cost_category (category_key, category_id, category_name) values
  (1, 'CAT01', 'Equipment'),
  (2, 'CAT02', 'Transport'),
  (3, 'CAT03', 'Utilities'),
  (4, 'CAT04', 'Site Administration'),
  (5, 'CAT05', 'Permits')
on conflict (category_key) do nothing;

-- Calendar: every day of 2025 generated in SQL (365 rows)
insert into rockshell.dim_date (date_key, full_date, day, month, quarter, year)
select to_char(d, 'YYYYMMDD')::int, d::date,
       extract(day from d)::int, extract(month from d)::int,
       extract(quarter from d)::int, extract(year from d)::int
from generate_series(date '2025-01-01', date '2025-12-31', interval '1 day') as g(d)
on conflict (date_key) do nothing;

-- Result shown in the editor
select 'dim_project' as dimension, count(*) as rows, sum(approved_budget_ghs) as total_budget_ghs from rockshell.dim_project
union all select 'dim_cost_category', count(*), null from rockshell.dim_cost_category
union all select 'dim_date', count(*), null from rockshell.dim_date;
