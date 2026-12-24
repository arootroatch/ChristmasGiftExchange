# Admin Resend Emails Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin page to find a person, correct a mistyped email address, preview the email they should have received, and send it.

**Architecture:** Two shared backend modules hold the logic: one rebuilds an email from a saved exchange, the other corrects a user's address (merging accounts if needed). Three thin admin endpoints expose them. A new "Emails" section in the admin portal reuses the Users section's search.

**Tech Stack:** Vanilla JS, Vite, Netlify functions, MongoDB, Zod 4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-admin-resend-emails-design.md`

## Global Constraints

- All new endpoints use `apiHandler` with `admin: true`.
- Compare and store addresses only after `normalizeEmail`; request bodies use `emailInputSchema`.
- Look people up by user ID, never by name.
- Preview and send must build the email with the same function (`buildResendEmail`).
- Correct the address first, then send. A failed send keeps the correction.
- Use the existing `mode` values: `secret-santa`, `quick-match`, `link`, `results-only`.
- The dev-only preview tool (`api-email-preview-get`) is unchanged.
- TDD: one test at a time. Only one Vitest process running at once.
- Work on a branch, `feat/admin-resend-emails`, and commit the spec and this plan first.
- End commit messages with the attribution line in use for the session.

## Review Focus

Each of these has a test in the task named.

1. **The send fails after a merge:** the mistyped account is gone, so a retry must use the surviving account's ID. (Tasks 3 and 4)
2. **Switching person, exchange or template quickly:** a slow, older preview must not replace the current one, and Send must stay disabled until the matching preview loads. (Task 4)
3. **The same `exchangeId` in two collections:** the draw page can both email results and create a link with one ID, so lookups need `mode` as well. (Task 1)
4. **An address differing only by case or spaces:** it is not a correction, so just send. (Tasks 2 and 4)
5. **Double-clicking Send:** only one email goes out. (Task 4)

## File Structure

| File | Responsibility |
|---|---|
| `netlify/shared/emailTemplates.mjs` (new) | Template name to module map, and rendering |
| `netlify/shared/resendableEmails.mjs` (new) | Which emails can be rebuilt for a user, and building them |
| `netlify/shared/emailCorrection.mjs` (new) | Deciding on and applying an address correction or merge |
| `netlify/functions/api-admin-email-{options-get,preview-get,post}.mjs` (new) | Thin endpoints |
| `src/admin/userSearch.js` (new) | Debounced user search, extracted from `usersSection.js` |
| `src/admin/emailsSection.js` (new) | The page |

---

### Task 1: Rebuild emails from saved exchanges

**Files:**
- Create: `netlify/shared/emailTemplates.mjs`, `netlify/shared/resendableEmails.mjs`
- Modify: `netlify/shared/emailProviders/postmark.mjs` (use `renderEmail`, removing its `templateModules`)
- Test: `spec/netlify-functions/resendableEmails.spec.js`

**Interfaces:**
- Consumes: `organizerGuideParams({user, mode, participantCount, exchangeId})` from `organizerNotification.mjs`; `subject(mode)` from `emails/organizerGuide.mjs`.
- Produces:
  - `renderEmail(templateName, parameters): Promise<string>` in `emailTemplates.mjs`. Throws `Unknown email template: <name>`.
  - `listResendOptions(user): Promise<Array<{exchangeId, createdAt, mode, organizerName: string|null, templates: Array<{name, label}>}>>`, newest first. Exchanges with no templates are omitted.
  - `buildResendEmail({user, exchangeId, mode, template}): Promise<{templateName, subject, parameters} | null>`. `null` means it can't be rebuilt for this user.

**Decisions:**
- `secret-santa` and `quick-match` live in `exchanges` (split by `isSecretSanta`), `link` in `linkExchanges`, `results-only` in `resultsExchanges`.
- Labels: `secret-santa` → `Recipient assignment`; `results-summary` → `Results summary`; `organizer-guide` → `Organizer guide`.
- Subjects: `Your gift exchange recipient name has arrived!`, `Your Gift Exchange Results`, and `subject(mode)`. Export the first from `giverNotification.mjs` as a constant and use it in `sendBatchEmails` too.
- `results-summary` always includes `organizerGuide` params. Without them the template claims to be the only copy, which is untrue for a saved exchange.
- If the recipient's user record is missing, the assignment email is neither offered nor built.

- [ ] **Step 1: Write the failing tests**, seeding with the `testData.js` factories. Set `process.env.URL = "https://example.test"`.

```js
it("builds the assignment email from the user's own assignment", async () => {
    // threePersonSecretSanta seeded with alex, whitney, hunter
    expect(await buildResendEmail({user: whitney, exchangeId: "three-person-secret-santa", mode: "secret-santa", template: "secret-santa"})).toEqual({
        templateName: "secret-santa",
        subject: "Your gift exchange recipient name has arrived!",
        parameters: {name: "Whitney", recipient: "Hunter"},
    });
});
it("picks the recipient by ID when two participants share a name", async () => {
    // givers samA -> whitney and samB -> hunter, both named "Sam"
    // build for samB: parameters.recipient is "Hunter"
});
it("offers a participant only the assignment email", async () => {
    // whitney: options[0].templates.map(t => t.name) toEqual ["secret-santa"]; organizerName "Alex"
});
it("offers an organizer who also takes part all three", async () => {
    // alex: ["secret-santa", "results-summary", "organizer-guide"]
});
it("offers only the guide for link, and only the summary for results-only", async () => {});
it("lists exchanges from all three collections newest first", async () => {});
it("uses mode to tell apart exchanges that share an exchangeId", async () => {
    // same id in linkExchanges and resultsExchanges: two options, and each mode builds from its own collection
});
it("includes every assignment and the organizer guide in the results summary", async () => {
    // emailed exchange: assignments has 3 {giver, recipient} name pairs; organizerGuide.mode is "secret-santa"
});
it("includes the draw link in a link exchange's guide", async () => {
    // parameters.drawUrl is `https://example.test/draw?id=${exchangeId}`
});
it("does not offer or build the assignment when the recipient's record is missing", async () => {});
it("returns null for a non-participant, a non-organizer's summary, and a template that doesn't fit the mode", async () => {});
```

- [ ] **Step 2: Run `npx vitest run --project backend spec/netlify-functions/resendableEmails.spec.js`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement both modules and switch `postmark.mjs` to `renderEmail`.**
- [ ] **Step 4: Run `npx vitest run --project backend`.** Expected: all PASS, including the existing email provider specs.
- [ ] **Step 5: Commit** as `feat: rebuild resendable emails from saved exchanges`.

---

### Task 2: Correct an email address

**Files:**
- Create: `netlify/shared/emailCorrection.mjs`
- Test: `spec/netlify-functions/emailCorrection.spec.js`

**Interfaces:**
- Consumes: collection getters from `db.mjs`; `normalizeEmail`, `isAdminEmail` from `email.mjs`.
- Produces:
  - `planEmailCorrection(user, newEmail): Promise<{action: "none"|"update"|"merge"|"refuse", exchangeCount: number, existingUser?: object, reason?: string}>`. Read-only.
  - `applyEmailCorrection(user, newEmail, plan): Promise<object>`. Returns the up-to-date user document to send to: unchanged for `none`, updated for `update`, the survivor for `merge`. Throws if given `refuse`.

**Decisions:**
- `exchangeCount` counts distinct documents the user is in or organized, across all three collections.
- Refusal reasons, exactly:
  - `The admin account's address can't be changed here.`
  - `Both accounts are in the same exchange, so they can't be merged.`
- "Same exchange" means both IDs are in one exchange's `participants`. One organizing and the other taking part is fine.
- Merge order: repoint references, update the survivor, then delete the mistyped account. Every step must be safe to run twice.
- Survivor's fields: `name` from the mistyped account; `wishlists` and `wishItems` joined, with the survivor's entries first and winning on duplicate `url`; `currency` from the survivor, else the mistyped account.
- Don't import from the 20261124 migration, which is deliberately frozen.

- [ ] **Step 1: Write the failing tests.**

```js
it("plans nothing when only case or spaces differ", async () => {
    expect((await planEmailCorrection(typo, "  JANE@Gmial.com ")).action).toBe("none");
});
it("updates the email in place and leaves exchanges untouched", async () => {
    // same _id, email "jane@gmail.com", exchange document toEqual its seeded value
});
it("plans a merge when the address has an account, without writing anything", async () => {
    // action "merge", existingUser._id is the survivor's, both users still exist
});
it("moves every reference to the surviving account and deletes the mistyped one", async () => {
    // exchanges: organizer, participants, giverId, recipientId, houses[].members; linkExchanges.organizer; resultsExchanges.organizer
    // an unrelated exchange is unchanged
});
it("combines wishlists by url, keeps the survivor's entry, and takes the mistyped account's name", async () => {});
it("can finish a merge that stopped before the delete", async () => {
    // apply, re-insert the mistyped user, plan and apply again: one user remains, no duplicate wishlist urls
});
it("refuses when both accounts take part in the same exchange", async () => {});
it("allows a merge when one organized the exchange the other is in", async () => {});
it("refuses to change the admin's address", async () => {});
it("counts exchanges across all three collections", async () => {});
```

- [ ] **Step 2: Run `npx vitest run --project backend spec/netlify-functions/emailCorrection.spec.js`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Use `updateMany` with `arrayFilters` for participants, assignments and house members.
- [ ] **Step 4: Re-run the same command.** Expected: all PASS.
- [ ] **Step 5: Commit** as `feat: correct a user's email address, merging accounts when needed`.

---

### Task 3: Admin endpoints

**Files:**
- Create: `netlify/functions/api-admin-email-options-get.mjs`, `api-admin-email-preview-get.mjs`, `api-admin-email-post.mjs` (same folder)
- Modify: `netlify/shared/emailProviders/postmark.mjs` (set `error.reason` to Postmark's `Message` on a failed single send)
- Test: one spec per endpoint in `spec/netlify-functions/`, plus a case in the existing Postmark spec under `spec/netlify-functions/emailProviders/`

**Interfaces:**
- Consumes: everything produced by Tasks 1 and 2; `findUserById` from `sessionUser.mjs`; `sendNotificationEmail` from `giverNotification.mjs`.
- Produces:

| Endpoint | Input | 200 response |
|---|---|---|
| `api-admin-email-options-get` | `?userId` | `{user: {_id, name, email}, exchanges}` (`exchanges` from `listResendOptions`) |
| `api-admin-email-preview-get` | `?userId&exchangeId&mode&template[&email]` | `{subject, html, correction?}` |
| `api-admin-email-post` | `{userId, exchangeId, mode, template, email, confirmedMerge = false}` | `{success: true, userId, email, correction: action}` |

`correction` in the preview is present only when `email` is given: `{action, exchangeCount, reason?, existingName?}`.

**Decisions:**
- Rate limits per minute: options 60, preview 60, post 10.
- Errors: 400 invalid input; 404 `User not found`; 404 `That email can't be rebuilt from this exchange`.
- `post`, in order: validate, build the email (404 before any change), plan, handle refusal or missing confirmation, apply, build again with the updated user, send.
  - `refuse` → 409 with the plan's `reason`.
  - `merge` without `confirmedMerge` → 409 `That address already has an account. Confirm to merge them.`
  - Duplicate key (code 11000) while updating, because an account was just created → the same 409.
  - Send failure → 502 `{error: error.reason ?? error.message, userId, email, correction}`, using the updated user's ID and email.
- Logging: `Admin corrected email` and `Admin resent email` at info; `Admin resend failed` at warn, not error, because error would email the admin about a failure already on their screen. Include `adminId`, `userId`, `exchangeId`, `template`, and the old and new addresses for corrections.

- [ ] **Step 1: Write the failing tests**, mocking `logger.mjs` and using `authCookie` as in `api-admin-view-as-post.spec.js`. Run with `CONTEXT` unset and stub `fetch`, so the Postmark request body can be checked.

```js
// every endpoint
it("returns 403 for a non-admin", async () => {});
it("returns 404 for an unknown user", async () => {});

// preview
it("returns the subject and rendered html", async () => { /* html contains the recipient's name */ });
it("reports the correction without changing anything", async () => { /* action "merge", existingName; both users still exist */ });
it("returns 400 for an invalid proposed address", async () => {});

// post
it("sends to the saved address without changing the user", async () => { /* correction "none"; Postmark To matches */ });
it("corrects the address, then sends to the new one", async () => { /* user updated; To is the new address; correction "update" */ });
it("sends exactly the html the preview returned", async () => {});
it("returns 409 for an unconfirmed merge and changes nothing", async () => { /* fetch not called; both users exist */ });
it("merges and sends when confirmed", async () => { /* response userId is the survivor's */ });
it("returns 409 with the reason when refused", async () => {});
it("changes nothing when the email can't be rebuilt", async () => { /* 404; user's email unchanged */ });
it("keeps the correction and returns Postmark's reason when the send fails", async () => {
    // Postmark replies 422 {ErrorCode: 300, Message: "Invalid 'To' address"}
    // 502; error is "Invalid 'To' address"; user's email is the new one
});
it("can be retried with the returned userId after a merge whose send failed", async () => { /* second post: 200, correction "none" */ });
```

- [ ] **Step 2: Run `npx vitest run --project backend spec/netlify-functions/api-admin-email`.** Expected: FAIL, modules not found.
- [ ] **Step 3: Implement the endpoints and `error.reason`.**
- [ ] **Step 4: Run `npx vitest run --project backend`.** Expected: all PASS.
- [ ] **Step 5: Commit** as `feat: add admin endpoints to preview and resend emails`.

---

### Task 4: Emails page

**Files:**
- Create: `src/admin/userSearch.js`, `src/admin/emailsSection.js`
- Modify: `src/admin/usersSection.js` (use `userSearch`), `src/admin/index.js` (add the section last, label `Emails`), `assets/styles/admin/base.css`
- Test: `spec/admin/emailsSection.spec.js`; update nav expectations in `spec/admin/index.spec.js`

**Interfaces:**
- Consumes: the Task 3 endpoints, and `api-admin-users-get?q=` → `{users: [{_id, name, email, isAdmin, ...}]}`.
- Produces:
  - `initUserSearch({input, container, renderUsers}): void`. Holds the current 300 ms debounce, stale-response guard, 403 message and error snackbar. `renderUsers(users)` returns HTML. It loads the empty query immediately.
  - `render(container): void` in `emailsSection.js`.

**Element hooks** (used by tests): `#emails-search`, `#emails-users`, `[data-email-user-id]` (row button, `Select`), `#emails-exchange`, `#emails-template` (selects), `#emails-to`, `#emails-subject`, `#emails-preview` (iframe), `#emails-send`, `#emails-confirm`, `#emails-confirm-yes`, `#emails-confirm-no`.

**Behavior:**
- Selecting a person loads their options and preselects the newest exchange and its first template. With no exchanges, show `No emails can be resent to this person.`
- Exchange option text: date, type (`Secret Santa`, `Gift exchange`, `Link draw`, `Results only`), and `organized by <name>`. Option values must distinguish `exchangeId` plus `mode`.
- The iframe uses `srcdoc` with an empty `sandbox` attribute. Escape all other server text with `escape`.
- Button text: `Send` when the trimmed, lowercased address matches the saved one, otherwise `Update address and send`, with the note `This will update the address on <name>'s account.`
- Send with an unchanged address posts straight away.
- Send with a changed address first requests the preview with `email`:
  - `refuse`: show the reason and don't post.
  - `update` or `merge`: show the confirmation. Confirming posts, with `confirmedMerge: true` only for a merge.
- Confirmation text: `Change <old> to <new>? This account is in <n> exchange(s).` For a merge, add `<new> already belongs to <existingName>. The two accounts will be merged, and this can't be undone.`
- Changing the person, exchange, template or address closes an open confirmation.
- Success: snackbar `Email sent to <email>`, with the page now holding the returned `userId` and `email` as saved.
- 502: show the returned `error`. If `userId` is present, hold the returned `userId` and `email` as well, so the next click is a plain resend. Use `fetch`, not `apiFetch`, which hides the message on 5xx responses.

- [ ] **Step 1: Extract `userSearch.js`, then run `npx vitest run --project frontend-pages spec/admin`.** Expected: all PASS with `usersSection.spec.js` unchanged.
- [ ] **Step 2: Write the failing tests**, following the `usersSection.spec.js` setup.

```js
it("lists Emails in the nav and shows it at /admin/emails", async () => {}); // index.spec.js
it("selecting a person previews the newest exchange's first template", async () => {
    // subject text shown; iframe srcdoc is the returned html; iframe has a sandbox attribute
});
it("only lists the templates for the selected exchange", async () => {});
it("says so when nothing can be resent", async () => {});
it("sends to the saved address without a confirmation", async () => {
    // body toEqual {userId, exchangeId, mode, template, email, confirmedMerge: false}
});
it("treats a case-only change as the same address", async () => { /* button "Send"; no confirmation */ });
it("asks before updating an address", async () => { /* old, new and count shown; no POST until confirmed */ });
it("warns about a merge and sends confirmedMerge", async () => {});
it("cancelling the confirmation sends nothing", async () => {});
it("editing the address closes the confirmation", async () => {});
it("shows the reason when a correction is refused", async () => {});
it("shows Postmark's reason, and retries with the returned userId", async () => {
    // first POST: 502 {error: "Invalid 'To' address", userId: "survivor", email: "new@x.com"}
    // second click: no confirmation, POST body has userId "survivor"
});
it("ignores an older preview that arrives late", async () => {});
it("keeps Send disabled until the preview loads", async () => {});
it("posts once when Send is double-clicked", async () => {});
it("escapes names", async () => {});
```

- [ ] **Step 3: Run `npx vitest run --project frontend-pages spec/admin`.** Expected: the new tests FAIL.
- [ ] **Step 4: Implement the section, wiring and styles.** Reuse the existing `admin-*` classes. The preview iframe is full width and at least 600px tall.
- [ ] **Step 5: Run `npx vitest run` and `npx eslint src spec netlify`.** Expected: all PASS, no lint errors.
- [ ] **Step 6: Check it in the running app** with the dev database, where emails are only logged. At desktop and phone widths, do a plain resend, a correction, a merge, and a send to an `@fail.test` address.
- [ ] **Step 7: Update the `project-map` and `backend-conventions` skills** with the new files and endpoints.
- [ ] **Step 8: Commit** as `feat: add admin page to correct addresses and resend emails`.

---

## Not in this plan

The name-matching bug in `api-giver-retry-post` and `sendBatchEmails` is a separate change, as the spec says.
