// Postmark's code for an address it refuses to send to (hard bounce, spam complaint, or suppression).
export const INACTIVE_RECIPIENT = 406;

// Postmark can leave the address blank in its inactive-recipient message ("Found inactive addresses: .").
export function fillBlankAddress(message, email) {
    return message?.replace("inactive addresses: .", () => `inactive addresses: ${email}.`);
}

// Postmark's /email/batch responds with one result per message, in request order.
// Failed entries omit To, so addresses must come from the request by position.
export function toBatchResult(messages, results) {
    const failures = results
        .map((r, i) => ({email: messages[i].to, errorCode: r.ErrorCode, message: fillBlankAddress(r.Message, messages[i].to)}))
        .filter(f => f.errorCode !== 0);
    return {
        emailsFailed: failures.map(f => f.email),
        undeliverableEmails: failures.filter(f => f.errorCode === INACTIVE_RECIPIENT).map(f => f.email),
        failures,
    };
}
