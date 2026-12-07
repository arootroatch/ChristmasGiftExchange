import {describe, it, expect, beforeAll, afterAll, afterEach, vi} from "vitest";
import {setupMongo, teardownMongo, cleanCollections} from "../shared/mongoSetup.js";
import {makeUser, seedUsers} from "../shared/testData.js";
import {authCookie, buildEvent} from "../shared/specHelper.js";

vi.mock("../../netlify/shared/logger.mjs", () => ({
    logger: {info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn()},
}));

describe("api-admin-stats-get", () => {
    let db, handler, mongo;

    const adminUser = makeUser({name: "Admin", email: "admin@example.com"});

    beforeAll(async () => {
        mongo = await setupMongo();
        ({db} = mongo);
        process.env.JWT_SECRET = "test-secret";
        process.env.ADMIN_EMAIL = "admin@example.com";
        ({handler} = await import("../../netlify/functions/api-admin-stats-get.mjs"));
    });

    afterEach(async () => {
        await cleanCollections(db, "users", "exchanges", "linkExchanges", "logs", "rateLimits");
    });

    afterAll(async () => {
        delete process.env.JWT_SECRET;
        delete process.env.ADMIN_EMAIL;
        await teardownMongo(mongo);
    });

    it("returns 403 for non-admin", async () => {
        const regular = makeUser({email: "user@example.com"});
        await seedUsers(db, regular);
        const response = await handler(buildEvent("GET", {headers: {cookie: await authCookie(regular._id)}}));
        expect(response.statusCode).toBe(403);
    });

    async function fetchStats(tz) {
        await seedUsers(db, adminUser);
        const response = await handler(buildEvent("GET", {
            headers: {cookie: await authCookie(adminUser._id)},
            ...(tz !== undefined && {queryStringParameters: {tz}}),
        }));
        return {response, body: JSON.parse(response.body)};
    }

    it("returns health, usage and engagement in the requested timezone", async () => {
        const {response, body} = await fetchStats("America/Chicago");
        expect(response.statusCode).toBe(200);
        expect(body.timezone).toBe("America/Chicago");
        expect(typeof body.generatedAt).toBe("string");
        expect(body.health.status).toBe("ok");
        expect(body.usage.daily).toHaveLength(60);
        expect(body.engagement.totalUsers).toBe(1);
    });

    it("falls back to UTC when no timezone is given", async () => {
        const {response, body} = await fetchStats();
        expect(response.statusCode).toBe(200);
        expect(body.timezone).toBe("UTC");
    });

    it("falls back to UTC for an unknown timezone", async () => {
        const {response, body} = await fetchStats("Mars/Base");
        expect(response.statusCode).toBe(200);
        expect(body.timezone).toBe("UTC");
    });

    it("canonicalizes timezone casing before querying", async () => {
        const {response, body} = await fetchStats("america/chicago");
        expect(response.statusCode).toBe(200);
        expect(body.timezone).toBe("America/Chicago");
    });
});
