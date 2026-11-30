-- =====================================================================
-- ETL STEP 1 of 3: EXTRACT                       (read-only, safe to rerun)
--  Read the raw finance batch exactly as received from the staging table
--  rockshell.stg_expenses: all values are text, nothing is checked or changed yet.
--  Expected: 410 rows (400 real expenses + 10 deliberately faulty rows, 401-410).
--  Run 00_create_staging_table.sql and import the CSV first (see README.txt).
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
--  SOURCE: the raw rows are NOT typed into this file. They are read from the
--  staging table rockshell.stg_expenses, which was loaded from the CSV file
--  Rockshell_Raw_Expenses_for_import.csv (see 1_Raw/00_create_staging_table.sql).
--  Each step is a separate Run, so each step reads the staging table again and
--  repeats the earlier steps' cleaning logic inside its own WITH (...) block.
-- =====================================================================
-- 1) The raw rows, straight from the staging table (Run this part on its own, or the whole file)
select raw_row_no, transaction_id, expense_date, project, category, amount, entered_by
from rockshell.stg_expenses
order by raw_row_no::int;

-- 2) Count check: the batch must have 410 rows (400 expenses + 10 faulty rows)
select count(*)                                              as raw_rows_in_staging,
       410                                                   as expected,
       case when count(*) = 410 then 'PASS' else 'FAIL' end   as status,
       count(*) filter (where raw_row_no::int > 400)          as faulty_rows_401_410
from rockshell.stg_expenses;
