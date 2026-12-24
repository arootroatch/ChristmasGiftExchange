# Admin Resend Emails: Design

## Intent
Someone didn't get their recipient email, usually because the organizer mistyped their address. The site owner (admin) needs to find that person, correct the address, and send the email again.

## Goals
- Find a person by name or email, including the mistyped one.
- Choose an email template and preview exactly what will be sent.
- Send to the saved address or a corrected one.
- Correcting an address fixes the user record, so the person can log in and see their exchange, and no invalid address is left behind.

## Non-goals
- No organizer-facing status, editing or resending. Judged more trouble than it's worth.
- No failures page. Rejected sends are already in the admin Logs.
- No bounce webhook or stored delivery status.
- No sending of arbitrary text, or of templates with hand-typed values.

## Approaches
- **Chosen: start from the person.** Values are filled in from the saved exchange, so the name of the recipient can't be mistyped, and the account can be fixed in the same step.
- Rejected: start from the template and type the values. Simpler and works for any template, but the admin must look up who drew whom, and the person's login stays broken.

For correcting the address:
- **Chosen: update the user record.** Exchanges refer to users by ID, so they need no change.
- Rejected: create a new user and repoint the exchange. It leaves the invalid user in the database.

## Design

### Page
New `emails` section in the admin portal ("Emails" in the sidebar, `/admin/emails`).

1. Search by name or email, using the existing `api-admin-users-get`.
2. Pick a person. Their exchanges are listed newest first, with date, type and organizer. The newest is preselected.
3. Pick a template. Only those that apply to this person in this exchange are offered:

| Template | Offered when |
|---|---|
| Recipient assignment (`secret-santa`) | They are a giver in an emailed exchange |
| Results summary (`results-summary`) | They organized an emailed or results-only exchange |
| Organizer guide (`organizer-guide`) | They organized an emailed or link exchange |

4. The preview shows the subject and the rendered email in a sandboxed iframe.
5. "Send to" is prefilled with the saved address. If it is changed, the page says the account will be updated, and the button reads "Update address and send". Otherwise it reads "Send".

Other templates aren't offered: verification codes and error alerts make no sense to resend, contact details are never stored, and wishlist notifications aren't part of this problem.

### Correcting the address
Applies only when the address differs after `normalizeEmail`.

- **The new address has no account:** update `email` on the existing user. Nothing else changes.
- **The new address already has an account** (they took part before, or signed up themselves). Emails are unique, so the two accounts are merged:
  - The account that already has the correct address survives.
  - References to the mistyped account move to it in `exchanges` (organizer, participants, assignments, house members), `linkExchanges.organizer` and `resultsExchanges.organizer`.
  - Wishlists and wish items are combined, with the surviving account's entries winning on duplicate URLs.
  - The name comes from the mistyped account, as it is what the organizer entered most recently. Creating an exchange already overwrites names this way.
  - The mistyped account is deleted last, so a merge that fails partway can be run again.
- **Both accounts are in the same exchange:** refuse with a clear message. Merging would make one person fill two spots.
- **The admin's own account:** its address can't be changed here, since `ADMIN_EMAIL` depends on it.

**Confirmation.** A mistyped address can belong to a real person who uses the site. Before changing an address, the page shows a confirmation naming the old and new addresses, how many exchanges the account is in, and whether it will be merged with an existing account.

### Sending
The address is corrected first, then the email is sent. If sending fails, the correction stays, and the page shows Postmark's reason so the admin can try again. Corrections, merges and sends are logged with the admin's ID.

### Backend
All endpoints use `apiHandler` with `admin: true`.

- `api-admin-email-options-get`: a user's exchanges and the templates available for each.
- `api-admin-email-preview-get`: the subject and HTML for a user, exchange and template. With a proposed address, it also reports whether that would update, merge or be refused.
- `api-admin-email-post`: takes the user, exchange, template and address; corrects if needed, then sends. If a merge is needed, the request must say it was confirmed; otherwise it returns 409.

One shared module builds the subject and values for a given user, exchange and template. Preview and send both use it, so they can't differ. Names are looked up by user ID, never matched by name. Address correction and merging go in their own shared module.

The dev-only preview tool stays as it is.

## Testing
- Backend: each template's values; which templates are offered; simple correction; merge across all three collections; refusal when both are in one exchange; admin account refusal; unconfirmed merge; failed send keeps the correction; non-admin access refused.
- Frontend: search and pick; template list; preview; button label and confirmation when the address changes; success and error messages.

## Separate change
`api-giver-retry-post` and `sendBatchEmails` match people by name, so two participants who end up with the same name could get the wrong recipient. Fix this on its own, by matching on user ID.

## Left to the builder
Exact layout and styling (follow the Users section), module names, and rate limits.
