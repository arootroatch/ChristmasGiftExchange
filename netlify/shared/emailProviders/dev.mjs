import {sendNotificationEmail, sendBatchNotificationEmails} from "../emailDispatch.mjs";
import {toBatchResult} from "./batchResults.mjs";

// Mirrors a real Postmark batch response so the shared parsing runs in dev: failed entries carry no To.
function fakePostmarkResult(m, i) {
    if (m.to.endsWith("@fail.test")) {
        return {ErrorCode: 406, Message: "[DEV] You tried to send to recipient(s) that have been marked as inactive."};
    }
    return {ErrorCode: 0, To: m.to, MessageID: `dev-${i}`};
}

sendBatchNotificationEmails.defmethod("dev", async (messages) => {
    for (const m of messages) {
        console.log(`[DEV EMAIL] Template: ${m.templateName} | To: ${m.to} | Subject: ${m.subject}`);
        console.log("[DEV EMAIL] Parameters:", JSON.stringify(m.parameters, null, 2));
    }
    return toBatchResult(messages, messages.map(fakePostmarkResult));
});

sendNotificationEmail.defmethod("dev", async (templateName, to, subject, parameters) => {
    console.log(`[DEV EMAIL] Template: ${templateName} | To: ${to} | Subject: ${subject}`);
    console.log("[DEV EMAIL] Parameters:", JSON.stringify(parameters, null, 2));
    if (to.endsWith("@fail.test")) {
        throw new Error(`[DEV] Simulated email failure for ${to}`);
    }
});
