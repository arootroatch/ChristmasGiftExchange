import {parseCookies, verifySession} from "./jwt.mjs";

const REDACTED = "[redacted]";
const MAX_CAUSES = 5;

// Login codes are credentials, and contact details are promised to givers only, never stored.
const ALWAYS_REDACTED = ["code", "address", "phone", "notes"];
// The alert email may show the draw, but logs are browsed casually and shouldn't spoil it.
const LOG_REDACTED = [...ALWAYS_REDACTED, "recipient"];

function parseBody(body) {
    if (!body) return undefined;
    try {
        return JSON.parse(body);
    } catch {
        return `[unparseable, ${body.length} characters]`;
    }
}

function redact(data, keys) {
    if (data === undefined) return undefined;
    return JSON.parse(JSON.stringify(data, (key, value) => keys.includes(key) ? REDACTED : value));
}

function stackWithCauses(error) {
    const stacks = [];
    for (let e = error; e && stacks.length <= MAX_CAUSES; e = e.cause) {
        stacks.push(e.stack || e.message || String(e));
    }
    return stacks.join("\nCaused by: ");
}

// Must not touch the database: it may be the thing that failed.
export async function buildErrorContext(event, error) {
    const {session} = parseCookies(event.headers?.cookie);
    const body = parseBody(event.body);
    const query = redact(event.queryStringParameters ?? undefined, ALWAYS_REDACTED);
    return {
        stack: stackWithCauses(error),
        request: {
            handlerStarted: Boolean(event.handlerStarted),
            requestId: event.headers?.["x-nf-request-id"],
            ip: event.ip,
            userAgent: event.headers?.["user-agent"],
            userId: session ? (await verifySession(session))?.userId : undefined,
            query,
        },
        emailBody: redact(body, ALWAYS_REDACTED),
        logBody: redact(body, LOG_REDACTED),
    };
}
