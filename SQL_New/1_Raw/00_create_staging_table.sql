-- STEP 0: create the landing (staging) table for the raw CSV.
-- Every column is text, so the messy values import without errors.
create table if not exists rockshell.stg_expenses (
  raw_row_no     text,
  transaction_id text,
  expense_date   text,
  project        text,
  category       text,
  amount         text,
  entered_by     text
);
