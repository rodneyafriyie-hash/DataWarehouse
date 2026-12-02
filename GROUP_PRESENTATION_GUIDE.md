# Rockshell Strategic Data Warehouse — Group Study & Brief Presentation Guide

**Course:** ICT404A — Data Warehousing and Mining (GIMPA)  
**Lecturer:** Dr. Nana Assyne  
**Group 2:** Rodney Afriyie, Blessed Johnson, Kofi Amoyaw, Peter Asante, Emmanuel Tei  

---

## 1. Why This Is Strategic (Not Operational)

| Operational System (What We Removed) | Strategic Data Warehouse (What We Built) |
|---|---|
| Individual receipt IDs (`FC00006`) & daily entries | **Portfolio performance** across **Months, Quarters, Locations & Project Types** |
| Rejected staging rows & clerk entry tracking | **Budget planning, regional allocation, cost concentration & portfolio risk** |
| Database ER diagram with `PK`, `FK`, `integer/text` | **Conceptual Star Schema** showing **Measures** (`Total Expenditure`, `Average Expenditure`, `Budget Utilization %`, `Share %`) & **Dimension Hierarchies** |

**Core Numbers (Live from Supabase):**
- **Total Approved Budget:** `GH₵ 11,426,147.00` (12 projects)
- **Total Expenditure:** `GH₵ 1,900,433.58` (**16.6%** utilization, `GH₵ 9,525,713.42` remaining)
- **Top Risk Watch:** **`P005` (Commercial, Tema)** at **77.5%** budget utilization (`Watch` status)
- **Top Cost Drivers:** **`Utilities` (23.2%)** & **`Equipment` (22.0%)** — together **45.2%** of total expenditure
- **Peak Period:** **Q3 (Jul–Sep)**, peaking in August (`GH₵ 206,550.74`)

---

## 2. Strategic Star Schema (How to Explain It Without PK/FK)

- **Business Process:** Strategic Project Financial Performance.
- **Grain:** Monthly expenditure summary per **Project** and **Cost Category** (built on clean verified expenses).
- **Center Fact (`Project Financial Performance`):**
  - **Measures:** `Total Expenditure (GHS)`, `Average Expenditure (GHS)`, `Expense Frequency`, `Expenditure Share (%)` *(plus derived project KPIs: `Budget Variance`, `Budget Utilization %`)*.
- **Three Surrounding Dimensions (with Hierarchies):**
  1. **Time Dimension:** `Year → Quarter → Month`
  2. **Project Dimension:** `Geographical Location → Project Type → Project Name` *(+ `Approved Budget`, stored once per project so it never double-counts)*
  3. **Cost Category Dimension:** `Category Name` (`Equipment`, `Transport`, `Utilities`, `Site Administration`, `Permits`)

---

## 3. Ultra-Brief 3-Minute Presentation Script (All 5 Members)

### 1. Rodney Afriyie — Strategic Objective *(25 sec)*
> *"Good morning. We are Group 2, presenting the Rockshell Strategic Project Cost Data Warehouse in Supabase PostgreSQL. Our objective is to support executive decisions on budget allocation, regional spending, and cost optimization across 12 construction projects using synthetic 2025 coursework data."*

### 2. Blessed Johnson — Conceptual Star Schema & Measures *(30 sec)*
> *"Our Star Schema models **Project Financial Performance** at the center surrounded by three dimensions: **Time** (`Year → Quarter → Month`), **Project** (`Location → Project Type → Project Name` plus Approved Budget), and **Cost Category**. Our key analytical measures are **Total Expenditure**, **Average Expenditure**, **Expense Frequency**, **Budget Utilization (%)**, and **Cost Share (%)**. Approved budgets stay in the Project dimension so summing expenses never multiplies a project's budget."*

### 3. Kofi Amoyaw — Architecture & Strategic Views *(25 sec)*
> *"Our architecture flows from messy CSV sources through SQL ETL into our Supabase star schema, where six strategic views calculate portfolio, regional, project-type, quarterly, and cost-driver metrics—feeding our executive web dashboard with zero operational receipt clutter."*

### 4. Emmanuel Tei — ETL & Data Quality *(25 sec + click Run in Supabase)*
> *"Behind the scenes, our ETL standardizes 408 formatting issues and filters out 10 invalid rows before loading 400 clean expenses. Rerunning `03_load.sql` inserts `0` rows because `transaction_id` is unique, and our 10 quality checks all pass."*

### 5. Peter Asante — Live Strategic Dashboard & Findings *(45 sec)*
> *(Show **Tab 1: Portfolio Overview**)*  
> *"On our live dashboard connected to Supabase: total portfolio budget is **GH₵ 11.43M**, total expenditure is **GH₵ 1.90M (16.6% utilized)**, and **P005** in Tema is our priority watch project at **77.5%**."*  
> *(Click **Location & Type**, then **Trends & Cost Drivers** & toggle Quarterly/Monthly)*  
> *"We can slice by **Location** and **Project Type**, roll up from **Monthly to Quarterly**, and see that **Utilities (23.2%)** and **Equipment (22.0%)** drive nearly half of all spending—our top targets for cost reduction. Thank you, sir—we are ready for questions."*

---

## 4. Tough Question Cheat Sheet

| Question from Dr. Assyne | Short, Direct Answer |
|---|---|
| **Why is this a Data Warehouse and not an operational DB?** | It separates analysis from daily receipt entry, consolidates clean historical facts into a Star Schema, and delivers aggregated strategic views (by quarter, city, project type, and cost driver). |
| **What are your measures?** | Stored base measure: `actual_cost_ghs`. Derived strategic measures: **Total Expenditure**, **Average Expenditure**, **Expense Frequency**, **Budget Utilization (%)**, **Remaining Budget**, and **Expenditure Share (%)**. |
| **Why is Approved Budget in the Project dimension?** | A project only has one budget. Storing it on the Project dimension prevents `SUM()` from multiplying the budget across multiple months or categories. |
| **Can you run live strategic queries against the database?** | Yes — in Supabase SQL Editor we run `SELECT * FROM rockshell.vw_strategic_by_location;` or `vw_strategic_by_type;` directly. |

---

## 5. Copy-Paste Strategic SQL Views (`08_strategic_views.sql`)

Paste this into the **Supabase SQL Editor** to create and run the 6 strategic views live:

```sql
-- 1. Strategic Portfolio KPIs
create or replace view rockshell.vw_strategic_portfolio_kpis with (security_invoker = true) as
with proj_spend as (
  select p.project_key, p.approved_budget_ghs,
         coalesce(sum(f.actual_cost_ghs), 0) as actual_spend_ghs,
         count(f.cost_key) as expense_count
  from rockshell.dim_project p
  left join rockshell.fact_project_cost f on f.project_key = p.project_key
  group by p.project_key, p.approved_budget_ghs
)
select round(sum(approved_budget_ghs), 2) as total_budget_ghs,
       round(sum(actual_spend_ghs), 2) as total_expenditure_ghs,
       round(sum(approved_budget_ghs) - sum(actual_spend_ghs), 2) as remaining_budget_ghs,
       round(100.0 * sum(actual_spend_ghs) / nullif(sum(approved_budget_ghs), 0), 1) as budget_utilization_pct,
       round(sum(actual_spend_ghs) / nullif(sum(expense_count), 0), 2) as avg_cost_per_expense_ghs,
       count(*) as total_projects,
       count(*) filter (where (100.0 * actual_spend_ghs / nullif(approved_budget_ghs, 0)) > 80) as at_risk_projects,
       count(*) filter (where (100.0 * actual_spend_ghs / nullif(approved_budget_ghs, 0)) between 50 and 80) as watch_projects
from proj_spend;

-- 2. Strategic Project Performance
create or replace view rockshell.vw_strategic_by_project with (security_invoker = true) as
with spend as (
  select project_key, round(sum(actual_cost_ghs), 2) as actual_expenditure_ghs,
         round(avg(actual_cost_ghs), 2) as avg_expenditure_ghs, count(*) as expense_frequency
  from rockshell.fact_project_cost group by project_key
)
select p.project_name, p.project_type, p.location,
       round(p.approved_budget_ghs, 2) as approved_budget_ghs,
       coalesce(s.actual_expenditure_ghs, 0.00) as actual_expenditure_ghs,
       round(p.approved_budget_ghs - coalesce(s.actual_expenditure_ghs, 0), 2) as budget_variance_ghs,
       round(100.0 * coalesce(s.actual_expenditure_ghs, 0) / nullif(p.approved_budget_ghs, 0), 1) as budget_utilization_pct,
       coalesce(s.avg_expenditure_ghs, 0.00) as avg_expenditure_ghs,
       coalesce(s.expense_frequency, 0) as expense_frequency,
       case
         when (100.0 * coalesce(s.actual_expenditure_ghs, 0) / nullif(p.approved_budget_ghs, 0)) > 100 then 'Over Budget'
         when (100.0 * coalesce(s.actual_expenditure_ghs, 0) / nullif(p.approved_budget_ghs, 0)) > 80 then 'At Risk'
         when (100.0 * coalesce(s.actual_expenditure_ghs, 0) / nullif(p.approved_budget_ghs, 0)) >= 50 then 'Watch'
         else 'On Track'
       end as portfolio_status
from rockshell.dim_project p
left join spend s on s.project_key = p.project_key
order by budget_utilization_pct desc;

-- 3. Strategic Performance by Location
create or replace view rockshell.vw_strategic_by_location with (security_invoker = true) as
with proj_spend as (
  select p.project_key, p.location, p.approved_budget_ghs,
         coalesce(sum(f.actual_cost_ghs), 0) as spent_ghs, count(f.cost_key) as expense_frequency
  from rockshell.dim_project p
  left join rockshell.fact_project_cost f on f.project_key = p.project_key
  group by p.project_key, p.location, p.approved_budget_ghs
)
select location, count(*) as project_count,
       round(sum(approved_budget_ghs), 2) as approved_budget_ghs,
       round(sum(spent_ghs), 2) as actual_expenditure_ghs,
       round(sum(approved_budget_ghs) - sum(spent_ghs), 2) as remaining_budget_ghs,
       round(100.0 * sum(spent_ghs) / nullif(sum(approved_budget_ghs), 0), 1) as budget_utilization_pct,
       round(100.0 * sum(spent_ghs) / nullif(sum(sum(spent_ghs)) over (), 0), 1) as share_of_total_spend_pct
from proj_spend group by location order by actual_expenditure_ghs desc;

-- 4. Strategic Performance by Project Type
create or replace view rockshell.vw_strategic_by_type with (security_invoker = true) as
with proj_spend as (
  select p.project_key, p.project_type, p.approved_budget_ghs,
         coalesce(sum(f.actual_cost_ghs), 0) as spent_ghs
  from rockshell.dim_project p
  left join rockshell.fact_project_cost f on f.project_key = p.project_key
  group by p.project_key, p.project_type, p.approved_budget_ghs
)
select project_type, count(*) as project_count,
       round(sum(approved_budget_ghs), 2) as approved_budget_ghs,
       round(sum(spent_ghs), 2) as actual_expenditure_ghs,
       round(100.0 * sum(spent_ghs) / nullif(sum(approved_budget_ghs), 0), 1) as budget_utilization_pct,
       round(avg(spent_ghs), 2) as avg_spend_per_project_ghs,
       round(100.0 * sum(spent_ghs) / nullif(sum(sum(spent_ghs)) over (), 0), 1) as share_of_total_spend_pct
from proj_spend group by project_type order by actual_expenditure_ghs desc;

-- 5. Strategic Quarterly Roll-Up
create or replace view rockshell.vw_strategic_quarterly_trend with (security_invoker = true) as
with q as (
  select d.year, d.quarter, 'Q' || d.quarter || ' ' || d.year as period_label,
         round(sum(f.actual_cost_ghs), 2) as actual_expenditure_ghs,
         round(avg(f.actual_cost_ghs), 2) as avg_expenditure_ghs, count(*) as expense_frequency
  from rockshell.fact_project_cost f join rockshell.dim_date d on d.date_key = f.date_key
  group by d.year, d.quarter
)
select year, quarter, period_label, actual_expenditure_ghs, avg_expenditure_ghs, expense_frequency,
       round(sum(actual_expenditure_ghs) over (order by year, quarter), 2) as cumulative_expenditure_ghs,
       round(100.0 * actual_expenditure_ghs / nullif(sum(actual_expenditure_ghs) over (), 0), 1) as share_of_annual_spend_pct
from q order by year, quarter;

-- 6. Strategic Cost Drivers
create or replace view rockshell.vw_strategic_cost_drivers with (security_invoker = true) as
select c.category_name, round(sum(f.actual_cost_ghs), 2) as actual_expenditure_ghs,
       round(100.0 * sum(f.actual_cost_ghs) / nullif(sum(sum(f.actual_cost_ghs)) over (), 0), 1) as expenditure_share_pct,
       round(avg(f.actual_cost_ghs), 2) as avg_cost_per_expense_ghs, count(*) as expense_frequency
from rockshell.fact_project_cost f
join rockshell.dim_cost_category c on c.category_key = f.category_key
group by c.category_key, c.category_name order by actual_expenditure_ghs desc;

-- Live queries to run in class:
select * from rockshell.vw_strategic_portfolio_kpis;
select * from rockshell.vw_strategic_by_location;
select * from rockshell.vw_strategic_by_type;
select * from rockshell.vw_strategic_quarterly_trend;
select * from rockshell.vw_strategic_cost_drivers;
```
