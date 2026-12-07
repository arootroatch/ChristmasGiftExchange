import {getExchangesCollection, getLinkExchangesCollection, getLogsCollection, getUsersCollection} from "./db.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

export function dateKey(date, tz) {
    return new Intl.DateTimeFormat("en-CA", {timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit"}).format(date);
}

export function dayKeys(now, tz, n) {
    const keys = [];
    for (let i = n - 1; i >= 0; i--) keys.push(dateKey(new Date(now.getTime() - i * DAY_MS), tz));
    return keys;
}

const LOG_TYPES = {
    "Unhandled error in API handler": "unhandled",
    "Exchange email send failures": "emailFailed",
    "Giver retry email failures": "emailFailed",
    "Failed to send error-alert email": "emailFailed",
    "Rate limit exceeded": "rateLimit",
    "Auth failed": "authFailed",
    "Admin check failed": "authFailed",
    "Login failed - invalid code": "authFailed",
    "Admin login failed - invalid code": "authFailed",
    "Origin rejected": "originRejected",
};

export function classifyLog(message) {
    return LOG_TYPES[message] ?? "other";
}

const HEALTH_DAYS = 30;
const WARNING_SPIKE_FLOOR = 5;
const WARNING_SPIKE_FACTOR = 3;

function isWarningSpike(warnings24h, logs) {
    const dailyAverage = logs.filter(l => l.level === "warn").length / HEALTH_DAYS;
    return warnings24h >= WARNING_SPIKE_FLOOR && warnings24h > WARNING_SPIKE_FACTOR * dailyAverage;
}

export async function healthStats({now, tz}) {
    const col = await getLogsCollection();
    const since = new Date(now.getTime() - HEALTH_DAYS * DAY_MS);
    const logs = await col.find(
        {timestamp: {$gte: since, $lte: now}, level: {$in: ["warn", "error"]}},
        {projection: {level: 1, message: 1, timestamp: 1}},
    ).toArray();

    const daily = dayKeys(now, tz, HEALTH_DAYS).map(date => ({date, errors: 0, warnings: 0}));
    const byDate = new Map(daily.map(d => [d.date, d]));
    const dayAgo = new Date(now.getTime() - DAY_MS);
    const last24h = {errors: 0, warnings: 0};
    const byType24h = {unhandled: 0, emailFailed: 0, rateLimit: 0, authFailed: 0, originRejected: 0, other: 0};

    for (const {level, message, timestamp} of logs) {
        const field = level === "error" ? "errors" : "warnings";
        const day = byDate.get(dateKey(timestamp, tz));
        if (day) day[field]++;
        if (timestamp >= dayAgo) {
            last24h[field]++;
            byType24h[classifyLog(message)]++;
        }
    }

    const status = last24h.errors > 0 || isWarningSpike(last24h.warnings, logs) ? "attention" : "ok";
    return {status, last24h, byType24h, daily};
}

const USAGE_DAYS = 60;
const USAGE_WINDOW_DAYS = USAGE_DAYS + 2;

async function countByDay(col, dateExpr, tz, since, groupExtra = {}) {
    return col.aggregate([
        {$addFields: {_statsDate: dateExpr}},
        {$match: {_statsDate: {$gte: since}}},
        {$group: {_id: {date: {$dateToString: {format: "%Y-%m-%d", date: "$_statsDate", timezone: tz}}, ...groupExtra}, count: {$sum: 1}}},
    ]).toArray();
}

export async function usageStats({now, tz}) {
    const since = new Date(now.getTime() - USAGE_WINDOW_DAYS * DAY_MS);
    const [exchangesCol, linkCol, usersCol] = await Promise.all([getExchangesCollection(), getLinkExchangesCollection(), getUsersCollection()]);
    const [exchanges, links, users] = await Promise.all([
        countByDay(exchangesCol, "$createdAt", tz, since, {secretSanta: {$eq: ["$isSecretSanta", true]}}),
        countByDay(linkCol, "$createdAt", tz, since),
        countByDay(usersCol, {$toDate: "$_id"}, tz, since),
    ]);

    const counts = new Map();
    const add = (date, field, n) => {
        if (!counts.has(date)) counts.set(date, {exchange: 0, secretSanta: 0, linkMode: 0, newUsers: 0});
        counts.get(date)[field] += n;
    };
    for (const {_id, count} of exchanges) add(_id.date, _id.secretSanta ? "secretSanta" : "exchange", count);
    for (const {_id, count} of links) add(_id.date, "linkMode", count);
    for (const {_id, count} of users) add(_id.date, "newUsers", count);

    const todayKey = dateKey(now, tz);
    const monthPrefix = todayKey.slice(0, 7);
    const zeros = () => ({exchange: 0, secretSanta: 0, linkMode: 0, newUsers: 0});
    const thisMonth = zeros();
    for (const [date, c] of counts) {
        if (!date.startsWith(monthPrefix)) continue;
        for (const field of Object.keys(thisMonth)) thisMonth[field] += c[field];
    }
    const daily = dayKeys(now, tz, USAGE_DAYS).map(date => {
        const {exchange, secretSanta, linkMode} = counts.get(date) ?? zeros();
        return {date, exchange, secretSanta, linkMode};
    });
    return {today: {...zeros(), ...counts.get(todayKey)}, thisMonth, daily};
}
