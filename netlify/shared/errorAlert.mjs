import {sendNotificationEmail} from "./emailDispatch.mjs";
import "./emailProviders/dev.mjs";
import "./emailProviders/postmark.mjs";

export const ADMIN_EMAIL = "alex@gift-exchange-generator.com";

function describeDetails({stack, ...rest}) {
    const extra = Object.keys(rest).length > 0 ? JSON.stringify(rest, null, 2) : null;
    return [stack, extra].filter(Boolean).join("\n\n");
}

export async function sendErrorAlert(message, {endpoint, handlerStarted, requestId, ip, userAgent, userId, query, body, ...details} = {}) {
    await sendNotificationEmail(
        "error-alert",
        ADMIN_EMAIL,
        `Gift Exchange error: ${message}`,
        {
            endpoint: endpoint ?? "n/a",
            timestamp: new Date().toISOString(),
            stackTrace: describeDetails(details),
            handlerStarted, requestId, ip, userAgent, userId, query, body,
        },
    );
}
