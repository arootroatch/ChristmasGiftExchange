import {escapeHtml} from './escapeHtml.mjs';

function detailRow(label, value) {
    if (value === undefined || value === null) return "";
    return `
    <tr>
        <td style="padding: 10px 20px; font-size: 14px; font-family: Arial, Helvetica, sans-serif;">
            <strong>${label}:</strong> ${escapeHtml(String(value))}
        </td>
    </tr>`;
}

function preBlock(text) {
    return `<pre style="background-color: #f4f4f4; padding: 16px; border-radius: 4px; overflow-x: auto; font-size: 13px;">${escapeHtml(text)}</pre>`;
}

function handlerStatus(handlerStarted) {
    if (handlerStarted === undefined) return undefined;
    return handlerStarted
        ? "Started before the error, so some data may have been saved"
        : "Never started, so nothing was saved";
}

export function render({endpoint, timestamp, stackTrace, handlerStarted, requestId, ip, userAgent, userId, query, body}) {
    return `<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
    <meta charset="UTF-8"/>
    <meta name="viewport" content="width=device-width,initial-scale=1.0"/>
    <title>Server Error Alert</title>
</head>
<body style="margin: 0; padding: 0; font-family: monospace; color: #000; background-color: #fff;">
<table role="presentation" style="width: 100%; border-collapse: collapse; border: 0; border-spacing: 0; padding: 20px;">
    <tr>
        <td style="padding: 20px; font-size: 24px; color: #b31e20; font-family: Arial, Helvetica, sans-serif;">
            Server Error in Gift Exchange Generator
        </td>
    </tr>${detailRow("Endpoint", endpoint)}${detailRow("Time", timestamp)}${detailRow("Handler", handlerStatus(handlerStarted))}${detailRow("Request ID", requestId)}${detailRow("IP", ip)}${detailRow("Browser", userAgent)}${detailRow("User ID", userId)}${detailRow("Query", query && JSON.stringify(query))}
    <tr>
        <td style="padding: 20px;">
            ${preBlock(stackTrace)}
        </td>
    </tr>${body === undefined ? "" : `
    <tr>
        <td style="padding: 20px;">
            <strong>Request body:</strong>
            ${preBlock(JSON.stringify(body, null, 2))}
        </td>
    </tr>`}
</table>
</body>
</html>`;
}

export async function getData() {
    return {
        endpoint: 'POST /api/exchange-post',
        timestamp: new Date().toISOString(),
        stackTrace: 'Error: Connection timeout\n    at MongoClient.connect (node_modules/mongodb/lib/mongo_client.js:234:23)\n    at handler (netlify/functions/api-exchange-post.mjs:15:5)\nCaused by: Error: connect ECONNREFUSED',
        handlerStarted: false,
        requestId: '01JFGXSAMPLE',
        ip: '203.0.113.7',
        userAgent: 'Mozilla/5.0 (sample)',
        body: {exchangeId: 'sample-exchange-id', participants: [{name: 'Alex', recipient: 'Whitney'}]},
    };
}
