ROCKSHELL SQL FILES (staging-table version: raw data comes from a CSV file)
===========================================================================
The raw expenses are NOT typed into the SQL. They are imported from a CSV file
into a staging (landing) table, rockshell.stg_expenses, and every ETL step
reads from that table in the Supabase SQL Editor.

Run each .sql file in the Supabase SQL Editor: open it, paste the whole file,
press Run. The folders are numbered in the order you use them.

RUN ORDER
---------
Step 0a  0_Setup/02_load_dimensions.sql
         Loads the 12 projects, 5 cost categories and every day of 2025.
         (Already done on the live warehouse. Safe to run again.)

Step 0b  1_Raw/00_create_staging_table.sql
         Creates rockshell.stg_expenses: 7 columns, ALL text
         (raw_row_no, transaction_id, expense_date, project, category, amount,
         entered_by). It is only a landing area: the raw rows sit here exactly
         as received, so nothing fails on import. It is NOT part of the star
         schema and no report reads it.

Step 0c  Import the CSV into the staging table (Supabase dashboard):
           1. Open Table Editor (left menu).
           2. In the schema dropdown at the top of the table list (it starts
              on "public"), choose rockshell.
           3. Click the table stg_expenses.
           4. Click the green "Insert" button, then "Import data from CSV".
           5. On the "Upload CSV" tab, pick
              1_Raw/Rockshell_Raw_Expenses_for_import.csv
              (its header row matches the column names exactly, so the columns
              line up by themselves).
           6. Check the preview, leave the settings as they are, and click
              "Import data".
           The table should now hold 410 rows.

Step 1   1_Raw/01_extract.sql            (EXTRACT, read-only)
         Shows the 410 raw rows from stg_expenses, plus a count check
         (expects 410 -> PASS).

Step 2   2_Transform/02_transform.sql    (TRANSFORM, read-only)
         Reads stg_expenses and cleans every column, one rule per column:
           id: trim + upper case
           date: rewrite every format as YYYY-MM-DD
           project / category: tidy text, then match code, official name or a
             nickname in a small lookup list
           amount: remove GHS, GH₵, ₵, commas and spaces
         Then checks every row. Result: 400 accepted, 10 REJECTED, each with one
         reason (duplicate FC00013, missing id, unknown project P999, unknown
         category CAT09, -250.00, abc, 2025-02-30, 2026-03-01, missing amount,
         0.00). fixed_columns shows what was cleaned (408 of 410 rows).

Step 3   3_Load/03_load.sql              (LOAD, writes to rockshell.fact_project_cost)
         Reads stg_expenses, repeats the cleaning, and saves only accepted rows
         that are not already there. On the live warehouse: 400 accepted,
         0 inserted, 400 skipped. Safe to run again: transaction_id is UNIQUE,
         so nothing is ever saved twice.

Step 4   4_Checks_and_Reports            (read-only)
         04_quality_checks.sql     10 checks on the warehouse, all PASS
         05a_budget_vs_actual_by_project.sql   P005 = 77.5% of budget used
         05b_spend_by_cost_category.sql        Utilities = 23.2% of spend
         05c_monthly_spend.sql                 spend per month

Shortcut 0_Setup/03_etl_load_expenses.sql
         The whole ETL (extract from stg_expenses, transform, load) in one Run,
         with a run report. Same result as steps 1, 2 and 3 together.

WHAT MAKES THE RAW ROWS MESSY (rows 401-410 are faulty on purpose)
  - dates in 4 formats: 2025-02-04, 2025.02.04, 03/02/2025, 3-Feb-25
    (slash dates are ALWAYS day/month/year; 3-Feb-25 always means 2025)
  - projects as a code (P005), full name (Rockshell Project 05) or nickname
    (Proj 05, Project 5), with mixed capitals and extra spaces
  - categories as a code (CAT03), name (Utilities) or nickname
    (utility, Fuel/Transport, Site Admin., Permits & Fees)
  - amounts with GHS, GH₵ or ₵, thousands commas and extra spaces
  - an "entered_by" column the warehouse does not need (it is ignored)

BLANK CELLS
  The importer saves empty CSV cells as NULL ("Set empty cells as NULL" is on
  by default). The SQL treats NULL and an empty text the same way
  (coalesce(..., '')), so the result is identical either way.

A NEW BATCH NEXT MONTH
  The staging table only holds the batch being processed. Before importing a
  new CSV, empty it in the SQL Editor:
      truncate table rockshell.stg_expenses;
  then repeat Step 0c with the new file and run steps 1-4. Emptying the staging
  table never touches the warehouse tables. Rows already loaded are skipped, so
  re-importing an old file adds nothing.

FILES IN 1_Raw
  00_create_staging_table.sql             creates the landing table
  Rockshell_Raw_Expenses_for_import.csv   the 410 raw rows, for the import
  Rockshell_Raw_Expenses_Messy.xlsx/.csv  the same rows as a spreadsheet for the
                                          presentation (with a Note column; use
                                          the _for_import file for the import)
  01_extract.sql                          Step 1

The raw rows clean up to exactly the same 400 expenses that are in the warehouse,
so every total (GHS 1,900,433.58), chart and finding stays the same.
