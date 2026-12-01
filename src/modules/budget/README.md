# Budget API

One annual budget per authenticated site. `GET /v1/budgets` lists years; `GET /v1/budgets/accounts` lists active postable profit-and-loss accounts; `GET /v1/budgets/:year` includes budget lines, revision history and actuals from journal detail. `GET /v1/budgets/:year/evidence?account=<id>&month=<1..12>` returns the journal detail rows and debit/credit totals behind one actual, using the same posting filter as the report. `POST /v1/budgets` creates a year and `PUT /v1/budgets/:year` revises it using the current `revision` (409 on stale write). There is no delete endpoint.

Older documents in the same collection store twelve values in `lines[].amounts` and may lack `revision` and `history`. Reads expand them into monthly rows without modifying the database. A user revision writes the new row format and saves the prior values in history.

Budget lines use `{ account, month: 1..12, amount }`. Each account/month pair is unique within a year. Only active postable accounts in categories PDP, PLN, HPP, BOP or BLN are accepted. Amounts are nonnegative, limited to the site's `decimalPrecision` (0–4), and stored as integer 1/10,000 units. Budgeting never posts a journal.

Actuals are grouped by account and UTC month from nondeleted journal detail for the site and year. Opening balances and closing journal lines are excluded. The account's normal balance determines actual direction. Variance is favorable when ordinary revenue exceeds plan or ordinary expense stays below plan; contra accounts reverse that interpretation. Expense lines warn at 80% utilization; zero plans have no utilization percentage. Responses include the site's precision.

All routes use `auth()` and `JP-BUDGET` menu rights. Default Super Admin and Accountant roles have create/read/update. The menu is added by the normal menu migration. Changes are logged with budget id, site, year, revision and user id.
