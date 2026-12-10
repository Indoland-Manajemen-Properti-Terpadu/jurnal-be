# Pending Change Module Documentation

## Overview
The `PendingChange` module is a generic approval workflow engine for the Jurnal backend (Accounting App). It acts as a "waiting room" for external systems or non-privileged users to request changes that affect the accounting balances (e.g. Sales, Journals).

Instead of modifying critical financial documents directly, a request creates a `PendingChange` document with status `PENDING`. An accountant or admin can then review and `APPROVE` the change, which triggers the actual business logic to update the data and generate any necessary journal entries.

## Structure
- **Model**: `pendingChange.model.js`, `pendingChangeSetting.model.js`
- **Controller**: `pendingChange.controller.js`
- **Service**: `pendingChange.service.js`
- **Routes**: `pendingChange.routes.js`
- **Scheduler**: `pendingChange.scheduler.js`
- **Constants**: `pendingChange.constant.js`

### Model Fields (`PendingChange`)
- `site`: The tenant/site ID.
- `type`: The type of change (e.g., `'FINE'`, `'SALE_PAYMENT'`, `'SALE_ADJUSTMENT'`, `'JOURNAL'`). Defined in `PENDING_CHANGE_TYPE`.
- `referenceModel`: The model this change applies to (e.g., `'Sale'`).
- `referenceId`: The ID of the document in the reference model. For an approved Midtrans withdrawal (`JOURNAL`, `payload.externalId` starts with `midtrans-withdrawal-`), this is the created `JournalTransaction` ID.
- `notes`: Midtrans withdrawal requests include the gross withdrawal amount (total journal credits) in Rupiah, formatted using the site's `decimalPrecision`. The same note is stored in `payload.notes`.
- `payload`: A generic JSON object containing the new data. For Midtrans withdrawals, `payload.referenceNumber` contains the withdrawal `order_id` and is copied to the approved journal. Retries with the same `externalId` return the existing PendingChange before checking reference-number uniqueness, including after approval.
- `status`: `'PENDING'` or `'APPROVED'`.
- `isAutoApproved`: Boolean, `true` if change was approved automatically.
- `autoApprovedAt`: Date of automatic approval.
- `autoApproveError`: Error message if automatic approval failed.

### Model Fields (`PendingChangeSetting`)
- `site`: Tenant/site ID (unique).
- `autoApproveTypes`: Array of `PENDING_CHANGE_TYPE` strings configured for auto-approval.
- `executionType`: `'IMMEDIATE'` (saat itu juga) or `'SCHEDULED'` (setiap pukul berapa).
- `scheduledTime`: String in 24-hour format `"HH:mm"` (e.g., `"02:00"`), required when `executionType` is `'SCHEDULED'`.
- `hideAutoApproved`: Boolean (default `true`), hides auto-approved and queued auto-approve pending changes from list/count.

## Auto-Approve Settings & Workflow

1. **Auto Approve by Type**:
   Admin can choose which pending change types to automatically approve (e.g. `['FINE', 'SALE_PAYMENT']`).

2. **Execution Timing**:
   - `IMMEDIATE`: Auto-approval runs instantly when the pending change is created via `pendingChangeService.createPendingChange()`.
   - `SCHEDULED`: Pending changes are created in `PENDING` status, and approved daily at `scheduledTime` (Asia/Jakarta timezone) by the background scheduler (`pendingChange.scheduler.js`).

3. **Hiding Auto-Approved Data**:
   - When `hideAutoApproved: true` (default), all pending changes with `isAutoApproved: true` and queued items awaiting scheduled auto-approval are hidden from `GET /v1/pending-changes` and `GET /v1/pending-changes/count`.
   - If an error occurs during auto-approval (`autoApproveError`), the item is automatically revealed so accountants can review and resolve it manually.
   - Pass query parameter `includeAutoApproved=true` to view/count all records regardless of settings.

### Settings Endpoints
- `GET /v1/pending-changes/settings` (or `GET /v1/settings/pending-changes`)
- `PUT /v1/pending-changes/settings` (or `PUT /v1/settings/pending-changes`)
  ```json
  {
    "autoApproveTypes": ["FINE", "SALE_PAYMENT"],
    "executionType": "SCHEDULED",
    "scheduledTime": "02:00",
    "hideAutoApproved": true
  }
  ```
- `POST /v1/pending-changes/run-auto-approve`: Manually trigger the scheduled auto-approve job for testing or operational needs.

## How to Add a New Feature to Pending Change

If an AI Agent or Developer needs to add a new approval workflow (for example, an approval for "Discount Request" from the property app), follow these steps:

### 1. Add a New Type
In `pendingChange.constant.js`, add a new type to `PENDING_CHANGE_TYPE`:
```javascript
const PENDING_CHANGE_TYPE = {
  FINE: 'FINE',
  SALE_PAYMENT: 'SALE_PAYMENT',
  SALE_ADJUSTMENT: 'SALE_ADJUSTMENT',
  DISCOUNT: 'DISCOUNT', // New type
};
```

### 2. Create the Request Endpoint
In the relevant service (e.g., `sale.service.js`), use `pendingChangeService.createPendingChange`:
```javascript
const pendingChange = await pendingChangeService.createPendingChange({
  site: siteId,
  type: PENDING_CHANGE_TYPE.DISCOUNT,
  referenceModel: 'Sale',
  referenceId: sale._id,
  payload: { requestedDiscount: 50000 }
});
```
*Note: Using `pendingChangeService.createPendingChange` ensures that immediate auto-approval rules are honored if configured.*

### 3. Implement the Approval Logic
In `pendingChange.service.js`, inside the `approvePendingChange` function, add a new condition for your type:

```javascript
  if (pendingChange.type === PENDING_CHANGE_TYPE.FINE && pendingChange.referenceModel === 'Sale') {
    await _approveFineChange(pendingChange, siteId);
  } else if (pendingChange.type === PENDING_CHANGE_TYPE.DISCOUNT && pendingChange.referenceModel === 'Sale') {
    await _approveDiscountChange(pendingChange, siteId); // Build this function
  } else { ... }
```

### 4. Build the Handler Function
Create the `_approveDiscountChange(pendingChange, siteId)` function inside `pendingChange.service.js` to handle the business logic:
- Fetch the reference document (e.g., `Sale`).
- Extract the data from `pendingChange.payload`.
- Apply the changes to the document.
- Generate any Journal entries needed.
- Save the document.

*Note: The `approvePendingChange` function automatically changes the status to `APPROVED` after your handler completes successfully.*

## Approving All Changes By Type
The module supports batch approvals via `approveAllPendingChanges(type, siteId)`. This function finds all `PENDING` changes of the specified type and loops through them, calling `approvePendingChange` for each one. This allows the frontend to have an "Approve All Fines" button.

