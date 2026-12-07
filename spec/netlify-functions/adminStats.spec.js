import {describe, it, expect, beforeAll, afterAll, afterEach} from "vitest";
import {setupMongo, teardownMongo, cleanCollections} from "../shared/mongoSetup.js";
import {classifyLog, dateKey, dayKeys, healthStats} from "../../netlify/shared/adminStats.mjs";

const NOW = new Date("2026-12-06T18:00:00Z");
const hoursAgo = (h) => new Date(NOW.getTime() - h * 60 * 60 * 1000);
const daysAgo = (d) => hoursAgo(d * 24);

describe("adminStats", () => {
    let db, mongo;

    beforeAll(async () => {
        mongo = await setupMongo();
        ({db} = mongo);
    });

    afterEach(async () => {
        await cleanCollections(db, "logs", "users", "exchanges", "linkExchanges");
    });

    afterAll(async () => {
        await teardownMongo(mongo);
    });

    const warnings = (count, at) => Array.from({length: count}, () => ({level: "warn", message: "Rate limit exceeded", timestamp: at}));
    const seedLogs = (...logs) => db.collection("logs").insertMany(logs.map(l => ({endpoint: null, ip: null, metadata: {}, ...l})));
    describe("dayKeys", () => {
        it("returns n day keys ending today, oldest first", () => {
            expect(dayKeys(new Date("2026-12-06T12:00Z"), "UTC", 3)).toEqual(["2026-12-04", "2026-12-05", "2026-12-06"]);
        });
    });

    describe("dateKey", () => {
        it("formats the date in the given timezone", () => {
            expect(dateKey(new Date("2026-12-07T02:00Z"), "America/Chicago")).toBe("2026-12-06");
        });
    });

    describe("classifyLog", () => {
        it.each([
            ["Unhandled error in API handler", "unhandled"],
            ["Exchange email send failures", "emailFailed"],
            ["Giver retry email failures", "emailFailed"],
            ["Failed to send error-alert email", "emailFailed"],
            ["Rate limit exceeded", "rateLimit"],
            ["Auth failed", "authFailed"],
            ["Admin check failed", "authFailed"],
            ["Login failed - invalid code", "authFailed"],
            ["Admin login failed - invalid code", "authFailed"],
            ["Origin rejected", "originRejected"],
            ["Write blocked in view-only mode", "other"],
        ])("classifies %s as %s", (message, type) => {
            expect(classifyLog(message)).toBe(type);
        });
    });

    describe("healthStats", () => {
        it("is ok with zeroed 30-day series when there are no logs", async () => {
            const health = await healthStats({now: NOW, tz: "UTC"});
            expect(health.status).toBe("ok");
            expect(health.last24h).toEqual({errors: 0, warnings: 0});
            expect(health.daily).toHaveLength(30);
            expect(health.daily.at(-1)).toEqual({date: "2026-12-06", errors: 0, warnings: 0});
            expect(health.daily.every(d => d.errors === 0 && d.warnings === 0)).toBe(true);
        });

        it("counts last-24h figures and buckets logs by day", async () => {
            await seedLogs(
                {level: "warn", message: "Rate limit exceeded", timestamp: hoursAgo(2)},
                {level: "error", message: "Unhandled error in API handler", timestamp: daysAgo(3)},
            );
            const health = await healthStats({now: NOW, tz: "UTC"});
            expect(health.last24h).toEqual({errors: 0, warnings: 1});
            expect(health.daily.find(d => d.date === "2026-12-03")).toEqual({date: "2026-12-03", errors: 1, warnings: 0});
            expect(health.daily.at(-1)).toEqual({date: "2026-12-06", errors: 0, warnings: 1});
        });

        it("counts last-24h logs by type and ignores older ones", async () => {
            await seedLogs(
                {level: "error", message: "Unhandled error in API handler", timestamp: hoursAgo(1)},
                {level: "error", message: "Exchange email send failures", timestamp: hoursAgo(2)},
                {level: "warn", message: "Rate limit exceeded", timestamp: hoursAgo(3)},
                {level: "warn", message: "Rate limit exceeded", timestamp: hoursAgo(4)},
                {level: "warn", message: "Login failed - invalid code", timestamp: hoursAgo(5)},
                {level: "warn", message: "Origin rejected", timestamp: hoursAgo(6)},
                {level: "warn", message: "Write blocked in view-only mode", timestamp: hoursAgo(7)},
                {level: "warn", message: "Rate limit exceeded", timestamp: hoursAgo(30)},
            );
            const health = await healthStats({now: NOW, tz: "UTC"});
            expect(health.byType24h).toEqual({unhandled: 1, emailFailed: 1, rateLimit: 2, authFailed: 1, originRejected: 1, other: 1});
        });

        it("needs attention when any error was logged in the last 24h", async () => {
            await seedLogs({level: "error", message: "Exchange email send failures", timestamp: hoursAgo(5)});
            expect((await healthStats({now: NOW, tz: "UTC"})).status).toBe("attention");
        });

        it("needs attention when 5+ warnings in 24h spike above 3x the daily average", async () => {
            await seedLogs(...warnings(5, hoursAgo(1)));
            expect((await healthStats({now: NOW, tz: "UTC"})).status).toBe("attention");
        });

        it("stays ok below the 5-warning floor", async () => {
            await seedLogs(...warnings(4, hoursAgo(1)));
            expect((await healthStats({now: NOW, tz: "UTC"})).status).toBe("ok");
        });

        it("stays ok when 24h warnings are within 3x the daily average", async () => {
            const baseline = Array.from({length: 29}, (_, i) => warnings(2, hoursAgo(30 + i * 24))).flat();
            await seedLogs(...warnings(6, hoursAgo(1)), ...baseline);
            expect((await healthStats({now: NOW, tz: "UTC"})).status).toBe("ok");
        });
    });
});
