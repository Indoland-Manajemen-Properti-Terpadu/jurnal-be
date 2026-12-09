# Notification routing

Notifications are stored per user so read state and unread counts stay private. The API exposes the event actor as
`from: { id, name }` and the individual recipient as `to`; the existing `user` recipient field remains for
compatibility. Older notifications without a sender return `from: null`.

For approval requests, `to` is each active user in the same site for whom the approval engine's `canDecide` returns
true at the current level, including Super Admin when the approval engine permits it. Separation of duties follows
the site's `purchaseSegregationOfDuties` setting. The submitter is excluded from their own pending approval notice.
Final approval, rejection, or return notices go to the active same-site submitter. `from` is the submitter on initial
submission and the actor on the subsequent approval, rejection, or return event.

The Biaya flow uses the same routing for submission and approval and notifies its submitter when a verifier returns
the request.
