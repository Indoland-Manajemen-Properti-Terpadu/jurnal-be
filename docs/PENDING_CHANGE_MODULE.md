# Pending Change Module Documentation

## Overview
The `PendingChange` module is a generic approval workflow engine for the Jurnal backend (Accounting App). It acts as a "waiting room" for external systems or non-privileged users to request changes that affect the accounting balances (e.g. Sales, Journals).

Instead of modifying critical financial documents directly, a request creates a `PendingChange` document with status `PENDING`. An accountant or admin can then review and `APPROVE` the change, which triggers the actual business logic to update the data and generate any necessary journal entries.

## Structure
- **Model**: `pendingChange.model.js`
- **Controller**: `pendingChange.controller.js`
- **Service**: `pendingChange.service.js`
- **Routes**: `pendingChange.routes.js`
- **Constants**: `pendingChange.constant.js`

### Model Fields
- `site`: The tenant/site ID.
- `type`: The type of change (e.g., `'FINE'`). Defined in `PENDING_CHANGE_TYPE`.
- `referenceModel`: The model this change applies to (e.g., `'Sale'`).
- `referenceId`: The ID of the document in the reference model.
- `payload`: A generic JSON object containing the new data.
- `status`: `'PENDING'` or `'APPROVED'`.

## How to Add a New Feature to Pending Change

If an AI Agent or Developer needs to add a new approval workflow (for example, an approval for "Discount Request" from the property app), follow these steps:

### 1. Add a New Type
In `pendingChange.constant.js`, add a new type to `PENDING_CHANGE_TYPE`:
```javascript
const PENDING_CHANGE_TYPE = {
  FINE: 'FINE',
  DISCOUNT: 'DISCOUNT', // New type
};
```

### 2. Create the Request Endpoint
In the relevant service (e.g., `sale.service.js`), instead of applying the discount directly, create a `PendingChange`:
```javascript
const pendingChange = await PendingChange.create({
  site: siteId,
  type: PENDING_CHANGE_TYPE.DISCOUNT,
  referenceModel: 'Sale',
  referenceId: sale._id,
  payload: { requestedDiscount: 50000 }
});
```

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
