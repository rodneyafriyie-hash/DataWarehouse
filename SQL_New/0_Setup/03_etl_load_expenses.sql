-- =====================================================================
-- 03  ETL: STAGE -> CLEAN -> VALIDATE -> REJECT -> LOAD the expense fact
--     Source: the staging table rockshell.stg_expenses, loaded from the CSV file
--     Rockshell_Raw_Expenses_for_import.csv (400 real expenses + 10 faulty rows).
--     Run 1_Raw/00_create_staging_table.sql and import the CSV first (README.txt).
--  The raw batch is a finance spreadsheet export (CSV), so it is MESSY on purpose:
--    * dates in 4 formats: 2025-02-04, 2025.02.04, 03/02/2025 and 3-Feb-25
--      (slash dates are ALWAYS day/month/year, the Ghana style: 03/02/2025 = 3 Feb 2025;
--       3-Feb-25 always means the year 2025)
--    * projects typed as a code (P005, ' p005 '), a full name (Rockshell Project 05,
--      ROCKSHELL PROJECT 05) or a nickname (Proj 05, Project 5)
--    * categories typed as a code (CAT03), a name (Utilities, UTILITIES) or a nickname
--      (utility, Fuel/Transport, Site Admin., Permits & Fees)
--    * amounts with GHS, GH₵ or ₵ in front, thousands commas and extra spaces
--      (GHS 12,500.40, ₵3,400.10, 1,200.00, 8000)
--    * an 'entered_by' column that the warehouse does not need (it is ignored)
--  All raw columns are plain text, so nothing fails when the batch is read in.
--     The working copies (clean rows, rejections) are TEMPORARY: they live only for
--     this run (this database session) and vanish afterwards. The only extra permanent
--     table is the landing table rockshell.stg_expenses. Run the WHOLE file in one go.
--     Safe to rerun: an expense already in the warehouse is never loaded twice.
-- =====================================================================

-- E1. EXTRACT: copy the raw text from the staging table rockshell.stg_expenses
--     (filled from the CSV). No types, no rules yet. A blank CSV cell arrives as NULL,
--     so coalesce(..., '') treats it as empty text.
drop table if exists pg_temp.stg_expense_raw;
create temp table stg_expense_raw as
select raw_row_no::int               as raw_row_no,
       coalesce(transaction_id, '')  as transaction_id,
       coalesce(expense_date, '')    as expense_date,
       coalesce(project, '')         as project,
       coalesce(category, '')        as category,
       coalesce(amount, '')          as amount,
       coalesce(entered_by, '')      as entered_by
from rockshell.stg_expenses;

do $$
begin
  if (select count(*) from stg_expense_raw) = 0 then
    raise exception 'The staging table rockshell.stg_expenses is empty: import Rockshell_Raw_Expenses_for_import.csv first';
  end if;
end $$;

-- E2. Dimensions must be loaded first (02_load_dimensions.sql)
do $$
begin
  if (select count(*) from rockshell.dim_project) = 0
     or (select count(*) from rockshell.dim_date) = 0
     or (select count(*) from rockshell.dim_cost_category) = 0 then
    raise exception 'Load the dimensions first: run 02_load_dimensions.sql';
  end if;
end $$;

-- E3. CLEAN: tidy every column, rewrite dates as YYYY-MM-DD, map names/nicknames
--     to codes, convert text to real types only when valid, look up dimension keys
drop table if exists pg_temp.stg_expense_clean;
create temp table stg_expense_clean as
with
-- ---------------------------------------------------------------------
-- LOOKUP LISTS used by the cleaning steps (small, typed in by hand)
-- ---------------------------------------------------------------------
month_names (mon, mm) as (          -- turns 'Feb' into '02' for dates like 3-Feb-25
  values ('JAN','01'), ('FEB','02'), ('MAR','03'), ('APR','04'), ('MAY','05'), ('JUN','06'),
         ('JUL','07'), ('AUG','08'), ('SEP','09'), ('OCT','10'), ('NOV','11'), ('DEC','12')
),
project_alias (alias, project_code) as (   -- nicknames staff use for each project
  values ('PROJ 01','P001'), ('PROJECT 1','P001'),   ('PROJ 02','P002'), ('PROJECT 2','P002'),
         ('PROJ 03','P003'), ('PROJECT 3','P003'),   ('PROJ 04','P004'), ('PROJECT 4','P004'),
         ('PROJ 05','P005'), ('PROJECT 5','P005'),   ('PROJ 06','P006'), ('PROJECT 6','P006'),
         ('PROJ 07','P007'), ('PROJECT 7','P007'),   ('PROJ 08','P008'), ('PROJECT 8','P008'),
         ('PROJ 09','P009'), ('PROJECT 9','P009'),   ('PROJ 10','P010'), ('PROJECT 10','P010'),
         ('PROJ 11','P011'), ('PROJECT 11','P011'),  ('PROJ 12','P012'), ('PROJECT 12','P012')
),
category_alias (alias, category_code) as ( -- other words staff use for each cost category
  values ('EQUIPMENT HIRE','CAT01'), ('EQUIP.','CAT01'),
         ('FUEL/TRANSPORT','CAT02'), ('TRANSPORTATION','CAT02'),
         ('UTILITY','CAT03'), ('UTILITIES (ECG/WATER)','CAT03'),
         ('SITE ADMIN','CAT04'), ('SITE ADMIN.','CAT04'), ('ADMIN','CAT04'),
         ('PERMIT','CAT05'), ('PERMITS & FEES','CAT05')
),
-- ---------------------------------------------------------------------
-- CLEAN STEP 1: tidy each column on its own (one rule per column)
-- ---------------------------------------------------------------------
tidy as (
  select r.*,
         -- id: remove spaces, make upper case ('fc00002 ' -> 'FC00002'); blank becomes NULL
         nullif(upper(trim(r.transaction_id)), '')                    as c_transaction_id,
         -- date: just remove spaces for now (the format is fixed in step 2)
         trim(r.expense_date)                                         as date_text,
         -- project: upper case, remove outside spaces, squeeze double spaces
         upper(trim(regexp_replace(r.project, '\s+', ' ', 'g')))      as project_text,
         -- category: same tidy-up as project
         upper(trim(regexp_replace(r.category, '\s+', ' ', 'g')))     as category_text,
         -- amount: delete 'GH₵', 'GHS', 'GHC', '₵', commas and spaces ('GHS 12,500.40' -> '12500.40')
         regexp_replace(r.amount, '(GH₵|GHS|GHC|₵|,|\s)', '', 'gi')    as c_amount_text
  from stg_expense_raw r
),
-- ---------------------------------------------------------------------
-- CLEAN STEP 2: rewrite every date as YYYY-MM-DD (one line per format)
-- ---------------------------------------------------------------------
dates as (
  select t.*,
         case
           -- 2025-02-04  : already in the right format
           when t.date_text ~ '^\d{4}-\d{2}-\d{2}$'   then t.date_text
           -- 2025.02.04  : swap the dots for dashes
           when t.date_text ~ '^\d{4}\.\d{2}\.\d{2}$' then replace(t.date_text, '.', '-')
           -- 03/02/2025 or 3/2/2025 : DAY/MONTH/YEAR, so reorder to year-month-day
           when t.date_text ~ '^\d{1,2}/\d{1,2}/\d{4}$'
                then split_part(t.date_text, '/', 3) || '-' || lpad(split_part(t.date_text, '/', 2), 2, '0')
                                                    || '-' || lpad(split_part(t.date_text, '/', 1), 2, '0')
           -- 3-Feb-25    : day-MonthName-2 digit year (always 20xx)
           when t.date_text ~ '^\d{1,2}-[A-Za-z]{3}-\d{2}$' and m.mm is not null
                then '20' || split_part(t.date_text, '-', 3) || '-' || m.mm
                          || '-' || lpad(split_part(t.date_text, '-', 1), 2, '0')
           -- anything else is left as typed, and will be rejected as an invalid date
           else t.date_text
         end as c_date_text
  from tidy t
  left join month_names m on m.mon = upper(split_part(t.date_text, '-', 2))
),
-- ---------------------------------------------------------------------
-- CLEAN STEP 3: turn project and category text into the official codes.
--   Try, in order: is it already a code? is it the official name? is it a known nickname?
--   If nothing matches, keep the tidied text so the reject reason shows what was typed.
-- ---------------------------------------------------------------------
codes as (
  select d.*,
         coalesce(p_code.project_id, p_name.project_id, pa.project_code, d.project_text)        as project_code,
         coalesce(c_code.category_id, c_name.category_id, ca.category_code, d.category_text)    as category_code
  from dates d
  left join rockshell.dim_project       p_code on p_code.project_id          = d.project_text
  left join rockshell.dim_project       p_name on upper(p_name.project_name) = d.project_text
  left join project_alias               pa     on pa.alias                   = d.project_text
  left join rockshell.dim_cost_category c_code on c_code.category_id         = d.category_text
  left join rockshell.dim_cost_category c_name on upper(c_name.category_name) = d.category_text
  left join category_alias              ca     on ca.alias                   = d.category_text
),
-- ---------------------------------------------------------------------
-- CLEAN STEP 4: convert text to real types ONLY when valid, and look up warehouse keys
-- ---------------------------------------------------------------------
clean as (
  select c.raw_row_no, c.transaction_id as raw_transaction_id,
         '[' || concat_ws('] [', c.transaction_id, c.expense_date, c.project, c.category, c.amount) || ']' as raw_values_before,
         c.c_transaction_id                                            as transaction_id,
         c.project_code, c.category_code, c.c_date_text, c.c_amount_text,
         case when pg_input_is_valid(c.c_date_text, 'date')      then c.c_date_text::date end            as expense_date,
         case when pg_input_is_valid(c.c_amount_text, 'numeric') then round(c.c_amount_text::numeric, 2) end as amount_ghs,
         -- which columns needed fixing (shown in the results so you can see the cleaning)
         nullif(concat_ws(', ',
           case when c.transaction_id is distinct from c.c_transaction_id then 'id' end,
           case when c.expense_date <> c.c_date_text   then 'date' end,
           case when c.project      <> c.project_code  then 'project' end,
           case when c.category     <> c.category_code then 'category' end,
           case when c.amount       <> c.c_amount_text then 'amount' end), '')          as fixed_columns,
         row_number() over (partition by c.c_transaction_id order by c.raw_row_no)     as copy_no,
         p.project_key, k.category_key
  from codes c
  left join rockshell.dim_project       p on p.project_id  = c.project_code
  left join rockshell.dim_cost_category k on k.category_id = c.category_code
)
select * from clean;

-- E4. VALIDATE: first broken rule wins, giving one clear reason per rejected row
drop table if exists pg_temp.etl_rejections;
create temp table etl_rejections as
select * from (
  select s.raw_row_no, s.raw_transaction_id, s.project_code, s.category_code, s.c_date_text, s.c_amount_text,
    case
      when s.transaction_id is null                                  then 'missing transaction id'
      when s.copy_no > 1                                             then 'duplicate transaction id in this batch'
      when s.expense_date is null                                    then 'invalid date: ' || s.c_date_text
      when not exists (select 1 from rockshell.dim_date d where d.full_date = s.expense_date)
                                                                     then 'date outside calendar dimension: ' || s.c_date_text
      when s.project_key is null                                     then 'unknown project code: ' || s.project_code
      when s.category_key is null                                    then 'unknown cost category: ' || s.category_code
      when s.c_amount_text = ''                                      then 'missing amount'
      when s.amount_ghs is null                                      then 'amount is not a number: ' || s.c_amount_text
      when s.amount_ghs <= 0                                         then 'amount must be greater than zero: ' || s.c_amount_text
      when s.amount_ghs >= 1e12                                      then 'amount too large: ' || s.c_amount_text
      when exists (select 1 from rockshell.fact_project_cost f
                   where f.transaction_id = s.transaction_id
                     and (f.project_key, f.category_key, f.actual_cost_ghs, f.date_key)
                         is distinct from (s.project_key, s.category_key, s.amount_ghs, to_char(s.expense_date,'YYYYMMDD')::int))
                                                                     then 'conflicts with an already-loaded expense'
    end as rejection_reason
  from stg_expense_clean s
) v
where rejection_reason is not null;

-- E5. LOAD (dimension keys already resolved). New expenses only, so reruns add nothing.
drop table if exists pg_temp.etl_load_result;
create temp table etl_load_result as
with accepted as (
  select s.* from stg_expense_clean s
  where not exists (select 1 from etl_rejections r where r.raw_row_no = s.raw_row_no)
), new_rows as (
  select a.* from accepted a
  where not exists (select 1 from rockshell.fact_project_cost f where f.transaction_id = a.transaction_id)
), ins as (
  insert into rockshell.fact_project_cost (cost_key, transaction_id, project_key, date_key, category_key, actual_cost_ghs)
  select (select coalesce(max(cost_key), 0) from rockshell.fact_project_cost) + row_number() over (order by n.transaction_id),
         n.transaction_id, n.project_key, to_char(n.expense_date, 'YYYYMMDD')::int, n.category_key, n.amount_ghs
  from new_rows n
  on conflict (transaction_id) do nothing
  returning 1
)
select (select count(*) from accepted)                      as accepted_rows,
       (select count(*) from ins)                           as inserted_rows,
       (select count(*) from accepted) - (select count(*) from ins) as already_loaded_rows;

-- E6. RUN REPORT (this is the result grid the SQL Editor shows)
select step, item, value from (
  select 1 as o, 0 as r, '1 Extract'  as step, 'raw rows staged'                       as item, (select count(*) from stg_expense_raw)::text as value
  union all select 2, 0, '2 Clean',    'rows that needed cleaning',                     (select count(*) from stg_expense_clean where fixed_columns is not null)::text
  union all select 3, 0, '3 Validate', 'accepted rows',                                 (select accepted_rows from etl_load_result)::text
  union all select 4, 0, '3 Validate', 'rejected rows',                                 (select count(*) from etl_rejections)::text
  union all select 5, 0, '4 Load',     'new expenses inserted',                         (select inserted_rows from etl_load_result)::text
  union all select 6, 0, '4 Load',     'skipped: already in warehouse (no double load)',(select already_loaded_rows from etl_load_result)::text
  union all select 7, 0, '5 Check',    'fact_project_cost rows now',                    (select count(*) from rockshell.fact_project_cost)::text
  union all select 8, 0, '5 Check',    'duplicate transaction ids in fact',             (select count(*) - count(distinct transaction_id) from rockshell.fact_project_cost)::text
  union all select 9, raw_row_no, '6 Rejected', 'row ' || raw_row_no || ' ' || coalesce(nullif(raw_transaction_id, ''), '(blank id)'), rejection_reason
  from etl_rejections
) report
order by o, r;
