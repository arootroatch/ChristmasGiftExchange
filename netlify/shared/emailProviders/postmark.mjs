import {sendNotificationEmail, sendBatchNotificationEmails} from "../emailDispatch.mjs";
import {renderEmail} from "../emailTemplates.mjs";
import {toBatchResult} from "./batchResults.mjs";

const INACTIVE_RECIPIENT = 406;

function isInactiveRecipient(responseBody) {
    try {
        return JSON.parse(responseBody).ErrorCode === INACTIVE_RECIPIENT;
    } catch {
        return false;
    }
}

sendNotificationEmail.defmethod("postmark", async (templateName, to, subject, parameters) => {
    const htmlBody = await renderEmail(templateName, parameters);

    const response = await fetch("https://api.postmarkapp.com/email", {
        method: "POST",
        headers: {
            "X-Postmark-Server-Token": process.env.POSTMARK_SERVER_TOKEN,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        body: JSON.stringify({
            From: "alex@gift-exchange-generator.com",
            To: to,
            Subject: subject,
            HtmlBody: htmlBody,
        }),
    });

    if (!response.ok) {
        const body = await response.text();
        const error = new Error(`Email send failed (${response.status}): ${templateName} to ${to} — ${body}`);
        error.inactiveRecipient = isInactiveRecipient(body);
        throw error;
    }
});

sendBatchNotificationEmails.defmethod("postmark", async (messages) => {
    const postmarkMessages = await Promise.all(messages.map(async (m) => ({
        From: "alex@gift-exchange-generator.com",
        To: m.to,
        Subject: m.subject,
        HtmlBody: await renderEmail(m.templateName, m.parameters),
    })));

    const response = await fetch("https://api.postmarkapp.com/email/batch", {
        method: "POST",
        headers: {
            "X-Postmark-Server-Token": process.env.POSTMARK_SERVER_TOKEN,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        body: JSON.stringify(postmarkMessages),
    });

    if (!response.ok) {
        const body = await response.text();
        throw new Error(`Batch email send failed (${response.status}): ${body}`);
    }

    return toBatchResult(messages, await response.json());
});
