import {getLogsCollection} from "./db.mjs";
import {getLogLevel} from "./settings.mjs";
import {sendErrorAlert} from "./errorAlert.mjs";

const LEVEL_ORDER = {debug: 0, info: 1, warn: 2, error: 3};

async function persist(level, message, endpoint, ip, metadata) {
    try {
        const col = await getLogsCollection();
        await col.insertOne({
            level,
            message,
            endpoint: endpoint ?? null,
            ip: ip ?? null,
            metadata,
            timestamp: new Date(),
        });
    } catch (error) {
        // Logging must never crash the app, but a lost log must still be visible somewhere.
        console.error("Failed to persist log", {message, error: error.message});
    }
}

async function alertAdmin(message, details) {
    try {
        await sendErrorAlert(message, details);
    } catch (error) {
        // alert: false — a failing alert must not try to alert about itself.
        await log("error", "Failed to send error-alert email", {alertFor: message, error: error.message}, {alert: false});
    }
}

async function log(level, message, {endpoint, ip, ...metadata} = {}, {alert = true, alertDetails} = {}) {
    const threshold = await getLogLevel();
    if (LEVEL_ORDER[level] < LEVEL_ORDER[threshold]) return;

    const consoleFn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
    const hasExtra = Object.keys(metadata).length > 0 || endpoint != null || ip != null;
    consoleFn(message, ...(hasExtra ? [{endpoint, ip, ...metadata}] : []));
    await persist(level, message, endpoint, ip, metadata);

    if (level === "error" && alert) await alertAdmin(message, {endpoint, ip, ...metadata, ...alertDetails});
}

export const logger = {
    info:  (msg, ctx) => log("info",  msg, ctx),
    warn:  (msg, ctx) => log("warn",  msg, ctx),
    // alertDetails go only in the alert email, overriding ctx; use for data that shouldn't be logged.
    error: (msg, ctx, alertDetails) => log("error", msg, ctx, {alertDetails}),
    debug: (msg, ctx) => log("debug", msg, ctx),
};
