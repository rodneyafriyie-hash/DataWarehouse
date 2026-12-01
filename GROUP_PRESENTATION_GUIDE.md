# Rockshell Data Warehouse — Group Presentation & Live Demo Guide

Use this guide alongside `Rockshell_Final_Live_Presentation.pptx` (and its PDF export). It maps each slide to your group's speakers and covers the four items Dr. Assyne requested (**Star schema**, **Architecture**, **Sources**, and **Queries sent to the database**).

---

## Pre-Presentation Checklist (2 Minutes Before Presenting)

Open **two browser tabs** before your turn:
1. **Tab 1 — Live Web Dashboard** (showing **Executive**, **Finance**, and **Project Manager** views connected to live Supabase).
2. **Tab 2 — Supabase SQL Editor** (project `kthdkdbrokrcokngnfpy`), with `SQL_New/4_Checks_and_Reports/06_role_views.sql` and `05a_budget_vs_actual_by_project.sql` ready to run.

---

## Slide-by-Slide Speaker Script

### Slide 1 — Title & Business Questions (**Rodney**)
- **What to say:**
  *"Our project is the Rockshell Project Cost Data Warehouse in Supabase PostgreSQL. We built it to answer two questions: how much each project spent against its approved budget, and how spending splits by cost category. All records are synthetic teaching data."*

### Slide 2 — Star Schema (**Johnson**) *(Covers: "Star schema")*
- **What to say:**
  *"We use a Star Schema with one central fact table, `fact_project_cost` (400 expense lines, 1 row = 1 expense), joined directly to three dimensions: `dim_project` (12 projects), `dim_date` (365 days of 2025), and `dim_cost_category` (5 categories). Budgets live in `dim_project`, not the fact table, so budgets are never double-counted."*

### Slide 3 — Architecture & Role Views (**Amoyaw**) *(Covers: "Architecture")*
- **What to say:**
  *"Data flows from CSV → staging table `rockshell.stg_expenses` → SQL ETL (`01_extract`, `02_transform`, `03_load`) → Star Schema tables in Supabase → three role-based views (**Executive**, **Finance**, and **Project Manager**) in our live web dashboard."*

### Slide 4 — Sources & ETL Cleaning (**Kofi**) *(Covers: "Sources" & "ETL")*
- **What to say:**
  *"Our source is a messy 410-row finance CSV (`Rockshell_Raw_Expenses_for_import.csv`) with 4 date formats, currency text (`GHS`/`₵`), nicknames like `Proj 05`, and 10 faulty rows. Transform SQL cleans 408 formatting issues, filters out the 10 invalid rows with reasons, and loads only the 400 valid expenses."*

### Slide 5 — Quality Checks & Safe Reruns (**Kofi**)
- **What to say:**
  *"Our quality script passes 10/10 checks (zero orphans, zero duplicates, zero negative costs). Because `transaction_id` is `UNIQUE` and load uses `ON CONFLICT DO NOTHING`, rerunning the ETL inserts 0 rows and skips all 400 already-loaded rows."*

### Slide 6 — Findings & Live Demo (**Peter**) *(Covers: "Queries sent to the database")*
1. **State the findings:**
   *"Total approved budget is GH₵11,426,147.00 and recorded spending is GH₵1,900,433.58 (16.6%). Project `P005` has used 77.5% (`Watch`), and `Utilities` is our largest category at 23.2% (GH₵441,514.65)."*
2. **Demo Tab 1 (Web App):**
   - **Executive:** Show the live Supabase badge, click **Refresh**, point out KPIs and `P005` Watch status.
   - **Finance:** Show category × month matrix, filter **Expense detail**, and scroll to **Rejected rows** (`401`–`410`).
   - **Project Manager:** Select `P005` to show its running total against the red approved-budget line.
3. **Demo Tab 2 (Supabase SQL Editor):**
   - Run `SELECT * FROM rockshell.vw_exec_summary;` (or `05a_budget_vs_actual_by_project.sql`) to prove live queries can be written and sent directly to the database.

### Slides 7 & 8 — Future Improvements & Close (**Rodney**)
- **What to say:**
  *"For everyday production use, we proposed a structured entry form with dropdowns plus nightly `pg_cron` ETL so bad data is prevented at entry. Thank you."*

---

## Quick Q&A Cheat Sheet

| Lecturer's Question | Your 1-Sentence Answer |
|---|---|
| **Why is budget in `dim_project` instead of `fact_project_cost`?** | Fact grain is 1 expense; putting budget on 39 expense rows would multiply a project's budget by 39 when summed. |
| **Why Star Schema instead of Snowflake?** | Dimensions are small (12 projects, 5 categories, 365 days), so keeping attributes in `dim_project` avoids extra JOINs. |
| **What if ETL runs twice?** | Nothing duplicates — `transaction_id` is `UNIQUE` and `03_load.sql` uses `ON CONFLICT DO NOTHING`. |
| **How do you handle dirty data?** | Standardize formatting (dates, currency, nicknames) and reject bad content (`P999`, `2025-02-30`, negative/zero amounts) with reasons. |
| **Can queries be sent to the database?** | Yes — in Supabase SQL Editor we can run any `SELECT` query against the star tables or the 7 role views. |
