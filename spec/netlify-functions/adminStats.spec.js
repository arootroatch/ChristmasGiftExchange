import {describe, it, expect, beforeAll, afterAll, afterEach} from "vitest";
import {ObjectId} from "mongodb";
import {setupMongo, teardownMongo, cleanCollections} from "../shared/mongoSetup.js";
import {makeExchange, makeLinkExchange, makeUser, seedExchange, seedLinkExchange, seedUsers} from "../shared/testData.js";
import {classifyLog, dateKey, dayKeys, engagementStats, healthStats, usageStats} from "../../netlify/shared/adminStats.mjs";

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

    const userCreatedAt = (date) => makeUser({_id: ObjectId.createFromTime(Math.floor(date.getTime() / 1000)), email: `${new ObjectId()}@x.com`});
    const warnings = (count, at) => Array.from({length: count}, () => ({level: "warn", message: "Rate limit exceeded", timestamp: at}));
    const seedLogs = (...logs) => db.collection("logs").insertMany(logs.map(l => ({endpoint: null, ip: null, metadata: {}, ...l})));
    describe("dayKeys", () => {
        it("returns n day keys ending today, oldest first", () => {
            expect(dayKeys(new Date("2026-12-06T12:00Z"), "UTC", 3)).toEqual(["2026-12-04", "2026-12-05", "2026-12-06"]);
        });

        it("yields each calendar day once across a DST change", () => {
            const keys = dayKeys(new Date("2026-12-07T05:30Z"), "America/Chicago", 60);
            expect(new Set(keys).size).toBe(60);
            expect(keys.at(-1)).toBe("2026-12-06");
            expect(keys[0]).toBe("2026-10-08");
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

    describe("usageStats", () => {
        const zeros = {exchange: 0, secretSanta: 0, linkMode: 0, newUsers: 0};

        it("returns zeros and a 60-day series for an empty database", async () => {
            const usage = await usageStats({now: NOW, tz: "UTC"});
            expect(usage.today).toEqual(zeros);
            expect(usage.thisMonth).toEqual(zeros);
            expect(usage.daily).toHaveLength(60);
            expect(usage.daily.at(-1)).toEqual({date: "2026-12-06", exchange: 0, secretSanta: 0, linkMode: 0});
        });

        it("counts today's exchanges by mode and new participants", async () => {
            await seedExchange(db, makeExchange({createdAt: hoursAgo(1)}));
            await seedExchange(db, makeExchange({createdAt: hoursAgo(2), isSecretSanta: true}));
            await seedExchange(db, makeExchange({createdAt: hoursAgo(3), isSecretSanta: true}));
            await seedLinkExchange(db, makeLinkExchange({createdAt: hoursAgo(4)}));
            await seedUsers(db, userCreatedAt(hoursAgo(1)), userCreatedAt(hoursAgo(2)), userCreatedAt(hoursAgo(3)));
            const usage = await usageStats({now: NOW, tz: "UTC"});
            expect(usage.today).toEqual({exchange: 1, secretSanta: 2, linkMode: 1, newUsers: 3});
            expect(usage.daily.at(-1)).toEqual({date: "2026-12-06", exchange: 1, secretSanta: 2, linkMode: 1});
        });

        it("counts an exchange missing isSecretSanta as a regular exchange", async () => {
            const legacy = makeExchange({createdAt: hoursAgo(1)});
            delete legacy.isSecretSanta;
            await seedExchange(db, legacy);
            const usage = await usageStats({now: NOW, tz: "UTC"});
            expect(usage.today).toMatchObject({exchange: 1, secretSanta: 0});
        });

        it("assigns days in the requested timezone", async () => {
            const now = new Date("2026-12-07T03:00Z");
            await seedExchange(db, makeExchange({createdAt: new Date("2026-12-07T02:00Z")}));
            await seedExchange(db, makeExchange({createdAt: new Date("2026-12-06T23:00Z")}));

            const chicago = await usageStats({now, tz: "America/Chicago"});
            expect(chicago.daily.at(-1)).toMatchObject({date: "2026-12-06", exchange: 2});

            const utc = await usageStats({now, tz: "UTC"});
            expect(utc.daily.at(-1)).toMatchObject({date: "2026-12-07", exchange: 1});
            expect(utc.today.exchange).toBe(1);
            expect(utc.thisMonth.exchange).toBe(2);
        });

        it("starts this month fresh on the 1st", async () => {
            const now = new Date("2026-12-01T12:00Z");
            await seedExchange(db, makeExchange({createdAt: new Date("2026-11-30T12:00Z")}));
            const usage = await usageStats({now, tz: "UTC"});
            expect(usage.thisMonth.exchange).toBe(0);
            expect(usage.daily.find(d => d.date === "2026-11-30").exchange).toBe(1);
        });

        it("derives new participants from the _id timestamp", async () => {
            await seedUsers(db, userCreatedAt(daysAgo(2)), userCreatedAt(daysAgo(40)));
            const usage = await usageStats({now: NOW, tz: "UTC"});
            expect(usage.thisMonth.newUsers).toBe(1);
            expect(usage.today.newUsers).toBe(0);
        });

        it("counts year to date from Jan 1 in the requested timezone", async () => {
            await seedExchange(db, makeExchange({createdAt: new Date("2026-02-10T12:00Z"), isSecretSanta: true}));
            await seedExchange(db, makeExchange({createdAt: new Date("2026-01-01T03:00Z")}));
            await seedExchange(db, makeExchange({createdAt: new Date("2025-12-20T12:00Z")}));
            await seedLinkExchange(db, makeLinkExchange({createdAt: new Date("2026-03-01T12:00Z")}));
            await seedUsers(db, userCreatedAt(new Date("2026-04-01T12:00Z")), userCreatedAt(new Date("2025-06-01T12:00Z")));
            const usage = await usageStats({now: NOW, tz: "America/Chicago"});
            expect(usage.ytd).toEqual({exchange: 0, secretSanta: 1, linkMode: 1, newUsers: 1});
        });

        it("counts all-time totals regardless of age", async () => {
            const legacy = makeExchange({createdAt: new Date("2020-12-01T12:00Z")});
            delete legacy.isSecretSanta;
            await seedExchange(db, legacy);
            await seedExchange(db, makeExchange({createdAt: hoursAgo(1), isSecretSanta: true}));
            await seedExchange(db, makeExchange({createdAt: new Date("2021-12-01T12:00Z"), isSecretSanta: true}));
            await seedLinkExchange(db, makeLinkExchange({createdAt: new Date("2019-12-01T12:00Z")}));
            await seedUsers(db, userCreatedAt(new Date("2018-01-01T12:00Z")), userCreatedAt(hoursAgo(1)));
            const usage = await usageStats({now: NOW, tz: "UTC"});
            expect(usage.allTime).toEqual({exchange: 1, secretSanta: 2, linkMode: 1, newUsers: 2});
        });
    });

    describe("engagementStats", () => {
        it("returns zeros for an empty database", async () => {
            expect(await engagementStats({now: NOW, tz: "UTC"})).toEqual({
                totalUsers: 0,
                wishlistUsers: 0,
                linkDraws: {drawn: 0, total: 0},
                linkExchanges: {total: 0, fullyDrawn: 0, stalled: 0},
                participants: {total: 0, avgGroupSize: 0},
                organizers: {withAccount: 0, anonymous: 0, repeat: 0},
            });
        });

        it("counts all participants and those with a wishlist or wish items", async () => {
            await seedUsers(db,
                makeUser({email: "a@x.com", wishlists: [{url: "https://x.com/list", title: "List"}]}),
                makeUser({email: "b@x.com", wishItems: [{url: "https://x.com/item", title: "Item", price: 0}]}),
                makeUser({email: "c@x.com"}),
            );
            const engagement = await engagementStats({now: NOW, tz: "UTC"});
            expect(engagement.totalUsers).toBe(3);
            expect(engagement.wishlistUsers).toBe(2);
        });

        const drawState = (...drawn) => drawn.map((hasDrawn, i) => ({name: `P${i}`, recipient: `R${i}`, hasDrawn}));

        it("summarizes link draw progress and stalled link exchanges", async () => {
            await seedLinkExchange(db, makeLinkExchange({createdAt: daysAgo(10), participants: drawState(true, true)}));
            await seedLinkExchange(db, makeLinkExchange({createdAt: daysAgo(10), participants: drawState(true, false, false)}));
            await seedLinkExchange(db, makeLinkExchange({createdAt: daysAgo(2), participants: drawState(false, false)}));
            const engagement = await engagementStats({now: NOW, tz: "UTC"});
            expect(engagement.linkDraws).toEqual({drawn: 3, total: 7});
            expect(engagement.linkExchanges).toEqual({total: 3, fullyDrawn: 1, stalled: 1});
        });

        it("totals this month's participants and average group size", async () => {
            const ids = (n) => Array.from({length: n}, () => new ObjectId());
            await seedExchange(db, makeExchange({createdAt: daysAgo(1), participants: ids(4)}));
            await seedLinkExchange(db, makeLinkExchange({createdAt: daysAgo(2), participants: drawState(false, false, false)}));
            await seedExchange(db, makeExchange({createdAt: daysAgo(10), participants: ids(10)}));
            const engagement = await engagementStats({now: NOW, tz: "UTC"});
            expect(engagement.participants).toEqual({total: 7, avgGroupSize: 3.5});
        });

        it("counts this month's organizers with and without accounts, and repeat organizers", async () => {
            const x = new ObjectId();
            const y = new ObjectId();
            const anonymous = makeExchange({createdAt: daysAgo(1)});
            delete anonymous.organizer;
            await seedExchange(db, makeExchange({createdAt: daysAgo(1), organizer: x}));
            await seedLinkExchange(db, makeLinkExchange({createdAt: daysAgo(40), organizer: x}));
            await seedLinkExchange(db, makeLinkExchange({createdAt: daysAgo(2), organizer: y}));
            await seedExchange(db, anonymous);
            const engagement = await engagementStats({now: NOW, tz: "UTC"});
            expect(engagement.organizers).toEqual({withAccount: 2, anonymous: 1, repeat: 1});
        });
    });
});
