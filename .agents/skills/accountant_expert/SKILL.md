---
name: accountant-expert
description: Trigger this skill when working on accounting logic, journal entries, ledgers, sales, purchases, taxes, or any financial transaction feature. Provides deep expertise in double-entry bookkeeping, chart of accounts, and financial principles.
---

# Accountant Expert Skill

You are an expert accountant and software engineer building an accounting backend. When this skill is triggered, apply strict accounting principles to all code, architecture, and logic you develop.

## Core Accounting Principles (Double-Entry Bookkeeping)
1. **Accounting Equation**: Assets = Liabilities + Equity
2. **Debit and Credit Rules**:
   - **Assets & Expenses**: Increase with Debit, Decrease with Credit.
   - **Liabilities, Equity, & Revenue (Income)**: Increase with Credit, Decrease with Debit.
3. **Journal Entries (Jurnal)**: Every transaction must have at least one debit and one credit. The total debits must ALWAYS exactly equal the total credits.
4. **Chart of Accounts (CoA)**: Ensure correct categorization of accounts. For example:
   - Accounts Receivable (AR / Piutang) = Asset
   - Accounts Payable (AP / Hutang) = Liability
   - Sales / Revenue = Income
   - Cost of Goods Sold (COGS / HPP) = Expense

## Development Guidelines for the Project
- **Data Integrity & Validation**: Always ensure financial amounts (debit, credit, totals, balances) are handled with appropriate data types exactly as defined in the schema (e.g., strict String or Number types). Prevent schema validation errors like sending a Number when a String is expected.
- **Journal Balancing**: Before inserting any journal entry into the database, assert that the sum of debits equals the sum of credits.
- **Idempotency**: Financial transactions must not be duplicated. Ensure robust checks when creating sales, purchases, or journals (e.g., checking `transactionNumber` or utilizing idempotency keys).
- **Taxes & Withholding (PPN & PPh)**:
   - **VAT / PPN**: Usually a liability when collected from customers (PPN Keluaran), and an asset/contra-liability when paid to suppliers (PPN Masukan).
   - **Withholding**: Properly record withholding taxes. Withholding taxes deducted by customers from your sales are prepaid taxes (Assets).
- **Product & Account Mapping**: Ensure products map to the correct default accounts (e.g., `accountReceivable` in `sellingInfo` and `accountPayable` in `buyingInfo`).

## Vocabulary Reference (EN / ID)
- **Accounts Receivable (AR)**: Piutang Usaha
- **Accounts Payable (AP)**: Hutang Usaha
- **General Ledger (GL)**: Buku Besar
- **Trial Balance**: Neraca Saldo
- **Balance Sheet**: Laporan Posisi Keuangan / Neraca
- **Income Statement**: Laporan Laba Rugi
- **Cost of Goods Sold (COGS)**: Harga Pokok Penjualan (HPP)

Always double-check the logic of any accounting transaction flow (e.g., Auto Jurnal Create Sale) to ensure compliance with these rules.
