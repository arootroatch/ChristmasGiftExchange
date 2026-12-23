import {logger} from "./logger.mjs";

// An undeliverable address is a typo or a dead mailbox for the organizer to correct, so it only warns.
// Anything else is a sending problem on our side, so it logs an error, which alerts the admin.
export async function logEmailFailures(action, context, {failures, undeliverableEmails}) {
    const undeliverable = failures.filter(f => undeliverableEmails.includes(f.email));
    const other = failures.filter(f => !undeliverableEmails.includes(f.email));
    if (undeliverable.length > 0) await logger.warn(`${action}: undeliverable addresses`, {...context, emailsFailed: undeliverable});
    if (other.length > 0) await logger.error(`${action}: email failures`, {...context, emailsFailed: other});
}
