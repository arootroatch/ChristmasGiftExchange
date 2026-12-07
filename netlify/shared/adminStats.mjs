import {ObjectId} from "mongodb";
import {getExchangesCollection, getLinkExchangesCollection, getLogsCollection, getUsersCollection} from "./db.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

export function dateKey(date, tz) {
    return new Intl.DateTimeFormat("en-CA", {timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit"}).format(date);
}

export function dayKeys(now, tz, n) {
    const today = new Date(`${dateKey(now, tz)}T00:00:00Z`);
    const keys = [];
    for (let i = n - 1; i >= 0; i--) {
        const day = new Date(today);
        day.setUTCDate(today.getUTCDate() - i);
        keys.push(day.toISOString().slice(0, 10));
    }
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

export function messageFilterForType(type) {
    const messages = Object.keys(LOG_TYPES);
    if (type === "other") return {$nin: messages};
    const ofType = messages.filter(m => LOG_TYPES[m] === type);
    return ofType.length ? {$in: ofType} : null;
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
const USAGE_WINDOW_DAYS = 367;

async function countByDay(col, {match, date}, tz, groupExtra = {}) {
    return col.aggregate([
        {$match: match},
        {$group: {_id: {date: {$dateToString: {format: "%Y-%m-%d", date, timezone: tz}}, ...groupExtra}, count: {$sum: 1}}},
    ]).toArray();
}

const createdSince = (since) => ({match: {createdAt: {$gte: since}}, date: "$createdAt"});
const idCreatedSince = (since) => ({match: {_id: {$gte: ObjectId.createFromTime(Math.floor(since.getTime() / 1000))}}, date: {$toDate: "$_id"}});

async function allTimeTotals(exchangesCol, linkCol, usersCol) {
    const [byMode, linkMode, newUsers] = await Promise.all([
        exchangesCol.aggregate([{$group: {_id: {$eq: ["$isSecretSanta", true]}, count: {$sum: 1}}}]).toArray(),
        linkCol.estimatedDocumentCount(),
        usersCol.estimatedDocumentCount(),
    ]);
    const countFor = (secretSanta) => byMode.find(m => m._id === secretSanta)?.count ?? 0;
    return {exchange: countFor(false), secretSanta: countFor(true), linkMode, newUsers};
}

export async function usageStats({now, tz}) {
    const since = new Date(now.getTime() - USAGE_WINDOW_DAYS * DAY_MS);
    const [exchangesCol, linkCol, usersCol] = await Promise.all([getExchangesCollection(), getLinkExchangesCollection(), getUsersCollection()]);
    const [exchanges, links, users, allTime] = await Promise.all([
        countByDay(exchangesCol, createdSince(since), tz, {secretSanta: {$eq: ["$isSecretSanta", true]}}),
        countByDay(linkCol, createdSince(since), tz),
        countByDay(usersCol, idCreatedSince(since), tz),
        allTimeTotals(exchangesCol, linkCol, usersCol),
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
    const zeros = () => ({exchange: 0, secretSanta: 0, linkMode: 0, newUsers: 0});
    const sumWithPrefix = (prefix) => {
        const total = zeros();
        for (const [date, c] of counts) {
            if (!date.startsWith(prefix)) continue;
            for (const field of Object.keys(total)) total[field] += c[field];
        }
        return total;
    };
    const daily = dayKeys(now, tz, USAGE_DAYS).map(date => {
        const {exchange, secretSanta, linkMode} = counts.get(date) ?? zeros();
        return {date, exchange, secretSanta, linkMode};
    });
    return {
        today: {...zeros(), ...counts.get(todayKey)},
        thisMonth: sumWithPrefix(todayKey.slice(0, 7)),
        ytd: sumWithPrefix(todayKey.slice(0, 4)),
        allTime,
        daily,
    };
}

const STALLED_AFTER_DAYS = 7;

async function linkDrawStats(linkCol, now) {
    const stalledBefore = new Date(now.getTime() - STALLED_AFTER_DAYS * DAY_MS);
    const [summary] = await linkCol.aggregate([
        {$project: {
            createdAt: 1,
            total: {$size: {$ifNull: ["$participants", []]}},
            drawn: {$size: {$filter: {input: {$ifNull: ["$participants", []]}, cond: "$$this.hasDrawn"}}},
        }},
        {$group: {
            _id: null,
            exchanges: {$sum: 1},
            total: {$sum: "$total"},
            drawn: {$sum: "$drawn"},
            fullyDrawn: {$sum: {$cond: [{$eq: ["$drawn", "$total"]}, 1, 0]}},
            stalled: {$sum: {$cond: [{$and: [{$lt: ["$drawn", "$total"]}, {$lt: ["$createdAt", stalledBefore]}]}, 1, 0]}},
        }},
    ]).toArray();
    return {
        linkDraws: {drawn: summary?.drawn ?? 0, total: summary?.total ?? 0},
        linkExchanges: {total: summary?.exchanges ?? 0, fullyDrawn: summary?.fullyDrawn ?? 0, stalled: summary?.stalled ?? 0},
    };
}

const MONTH_LOOKBACK_DAYS = 32;

async function thisMonthExchanges(cols, now, tz) {
    const since = new Date(now.getTime() - MONTH_LOOKBACK_DAYS * DAY_MS);
    const monthPrefix = dateKey(now, tz).slice(0, 7);
    const projection = {createdAt: 1, organizer: 1, groupSize: {$size: {$ifNull: ["$participants", []]}}};
    const docs = (await Promise.all(cols.map(col =>
        col.find({createdAt: {$gte: since, $lte: now}}, {projection}).toArray()))).flat();
    return docs.filter(d => dateKey(d.createdAt, tz).startsWith(monthPrefix));
}

function participantStats(exchanges) {
    const total = exchanges.reduce((sum, e) => sum + e.groupSize, 0);
    const avgGroupSize = exchanges.length ? Math.round((total / exchanges.length) * 10) / 10 : 0;
    return {total, avgGroupSize};
}

async function organizerStats(cols, exchanges) {
    const organizerIds = [...new Map(exchanges.filter(e => e.organizer).map(e => [e.organizer.toString(), e.organizer])).values()];
    const allTime = organizerIds.length === 0 ? [] : (await Promise.all(cols.map(col => col.aggregate([
        {$match: {organizer: {$in: organizerIds}}},
        {$group: {_id: "$organizer", count: {$sum: 1}}},
    ]).toArray()))).flat();
    const totals = new Map();
    for (const {_id, count} of allTime) totals.set(_id.toString(), (totals.get(_id.toString()) ?? 0) + count);

    const withAccount = exchanges.filter(e => e.organizer).length;
    return {
        withAccount,
        anonymous: exchanges.length - withAccount,
        repeat: [...totals.values()].filter(count => count >= 2).length,
    };
}

export async function engagementStats({now, tz}) {
    const [usersCol, exchangesCol, linkCol] = await Promise.all([getUsersCollection(), getExchangesCollection(), getLinkExchangesCollection()]);
    const [totalUsers, wishlistUsers, links, monthExchanges] = await Promise.all([
        usersCol.countDocuments({}),
        usersCol.countDocuments({$or: [{"wishlists.0": {$exists: true}}, {"wishItems.0": {$exists: true}}]}),
        linkDrawStats(linkCol, now),
        thisMonthExchanges([exchangesCol, linkCol], now, tz),
    ]);
    return {
        totalUsers,
        wishlistUsers,
        ...links,
        participants: participantStats(monthExchanges),
        organizers: await organizerStats([exchangesCol, linkCol], monthExchanges),
    };
}
