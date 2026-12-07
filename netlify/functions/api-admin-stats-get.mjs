import {apiHandler} from "../shared/middleware.mjs";
import {engagementStats, healthStats, usageStats} from "../shared/adminStats.mjs";
import {ok} from "../shared/responses.mjs";

function resolveTimezone(tz) {
    if (!tz) return "UTC";
    try {
        new Intl.DateTimeFormat("en-US", {timeZone: tz});
        return tz;
    } catch {
        return "UTC";
    }
}

export const handler = apiHandler("GET", async (event) => {
    const tz = resolveTimezone(event.queryStringParameters?.tz);
    const now = new Date();
    const [health, usage, engagement] = await Promise.all([
        healthStats({now, tz}),
        usageStats({now, tz}),
        engagementStats({now, tz}),
    ]);
    return ok({generatedAt: now.toISOString(), timezone: tz, health, usage, engagement});
}, {admin: true, maxRequests: 30, windowMs: 60000});
