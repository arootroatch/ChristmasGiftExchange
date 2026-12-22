import {afterAll, afterEach, beforeAll, describe, expect, it, vi} from 'vitest';

describe('db utility', () => {
    let consoleLogSpy;
    let consoleErrorSpy;
    let getDb, getUsersCollection, getExchangesCollection, getLinkExchangesCollection, getSettingsCollection;

    beforeAll(async () => {
        consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
        consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        const module = await import('../../netlify/shared/db.mjs');
        getDb = module.getDb;
        getUsersCollection = module.getUsersCollection;
        getExchangesCollection = module.getExchangesCollection;
        getLinkExchangesCollection = module.getLinkExchangesCollection;
        getSettingsCollection = module.getSettingsCollection;
    });

    afterAll(async () => {
        consoleLogSpy.mockRestore();
        consoleErrorSpy.mockRestore();
    });

    describe('getDb', () => {
        it('returns a database object', async () => {
            const db = await getDb();
            expect(db).toBeDefined();
            expect(db.databaseName).toBe('test-db');
        });
    });

    describe('getUsersCollection', () => {
        it('returns the users collection', async () => {
            const collection = await getUsersCollection();
            expect(collection).toBeDefined();
            expect(collection.collectionName).toBe('users');
        });

        it('can insert and retrieve documents', async () => {
            const collection = await getUsersCollection();
            await collection.insertOne({email: 'test@test.com', name: 'Test'});
            const doc = await collection.findOne({email: 'test@test.com'});
            expect(doc.name).toBe('Test');
            await collection.deleteMany({});
        });
    });

    describe('getExchangesCollection', () => {
        it('returns the exchanges collection', async () => {
            const collection = await getExchangesCollection();
            expect(collection).toBeDefined();
            expect(collection.collectionName).toBe('exchanges');
        });
    });

    describe('getLinkExchangesCollection', () => {
        it('returns the linkExchanges collection', async () => {
            const collection = await getLinkExchangesCollection();
            expect(collection).toBeDefined();
            expect(collection.collectionName).toBe('linkExchanges');
        });
    });

    describe('getSettingsCollection', () => {
        it('returns the settings collection', async () => {
            const collection = await getSettingsCollection();
            expect(collection).toBeDefined();
            expect(collection.collectionName).toBe('settings');
        });
    });

});

describe("getDb with failed connection", () => {
    it("throws 'Database unavailable' when connection fails", async () => {
        const originalUri = process.env.MONGO_DB_URI;
        process.env.MONGO_DB_URI = "mongodb://localhost:27099/?serverSelectionTimeoutMS=100";

        vi.resetModules();
        const {getDb} = await import("../../netlify/shared/db.mjs");

        await expect(getDb()).rejects.toThrow("Database unavailable");

        process.env.MONGO_DB_URI = originalUri;
        vi.resetModules();
    }, 15000);
});

describe("recovering from a failed connection", () => {
    const workingUri = process.env.MONGO_DB_URI;

    afterEach(() => {
        process.env.MONGO_DB_URI = workingUri;
        delete process.env.CONTEXT;
        vi.resetModules();
    });

    it("reconnects on the next request to the same function instance", async () => {
        process.env.CONTEXT = "dev";
        process.env.MONGO_DB_URI = "mongodb://localhost:27099";
        vi.resetModules();
        const {apiHandler} = await import("../../netlify/shared/middleware.mjs");
        const {getDb} = await import("../../netlify/shared/db.mjs");
        const handler = apiHandler("GET", async () => {
            await (await getDb()).command({ping: 1});
            return {statusCode: 200};
        });
        const request = () => handler({httpMethod: "GET", path: "/api/test", headers: {}});

        const startedAt = Date.now();
        expect((await request()).statusCode).toBe(500);
        // One 5s connection attempt; more would risk timing out before the alert email is sent.
        expect(Date.now() - startedAt).toBeLessThan(9000);

        process.env.MONGO_DB_URI = workingUri;
        expect((await request()).statusCode).toBe(200);
    }, 30000);
});
