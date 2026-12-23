import {describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi} from "vitest";
import {setupMongo, teardownMongo, cleanCollections} from "../shared/mongoSetup.js";
import {makeUser, makeExchange, seedUsers, seedExchange, findUser, findExchange} from "../shared/testData.js";
import {authCookie, buildEvent} from "../shared/specHelper.js";

vi.mock("../../netlify/shared/logger.mjs", () => ({
    logger: {info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn()},
}));

const ENV = {JWT_SECRET: "test-secret", ADMIN_EMAIL: "admin@example.com", URL: "https://example.test", POSTMARK_SERVER_TOKEN: "token", CONTEXT: undefined};

describe("admin email endpoints", () => {
    let db, mongo, logger, optionsGet, previewGet, emailPost;
    const originalEnv = {};

    const admin = makeUser({name: "Admin", email: "admin@example.com"});
    const typo = makeUser({name: "Jane", email: "jane@gmial.com"});
    const jane = makeUser({name: "Jane Doe", email: "jane@gmail.com"});
    const sam = makeUser({name: "Sam", email: "sam@example.com"});
    const exchange = makeExchange({
        exchangeId: "ex-1",
        isSecretSanta: true,
        organizer: sam._id,
        participants: [typo._id, sam._id],
        assignments: [{giverId: typo._id, recipientId: sam._id}, {giverId: sam._id, recipientId: typo._id}],
    });
    const target = {userId: typo._id.toString(), exchangeId: "ex-1", mode: "secret-santa", template: "secret-santa"};

    beforeAll(async () => {
        for (const [key, value] of Object.entries(ENV)) {
            originalEnv[key] = process.env[key];
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        mongo = await setupMongo();
        ({db} = mongo);
        ({logger} = await import("../../netlify/shared/logger.mjs"));
        ({handler: optionsGet} = await import("../../netlify/functions/api-admin-email-options-get.mjs"));
        ({handler: previewGet} = await import("../../netlify/functions/api-admin-email-preview-get.mjs"));
        ({handler: emailPost} = await import("../../netlify/functions/api-admin-email-post.mjs"));
    });

    beforeEach(async () => {
        vi.stubGlobal("fetch", vi.fn(async () => ({ok: true})));
        await seedUsers(db, admin, typo, sam);
        await seedExchange(db, {...exchange});
    });

    afterEach(async () => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
        await cleanCollections(db, "users", "exchanges", "rateLimits");
    });

    afterAll(async () => {
        for (const [key, value] of Object.entries(originalEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        await teardownMongo(mongo);
    });

    const parse = response => ({status: response.statusCode, body: JSON.parse(response.body)});
    const cookie = async user => ({cookie: await authCookie(user._id)});
    const get = async (handler, queryStringParameters, asUser = admin) =>
        parse(await handler(buildEvent("GET", {queryStringParameters, headers: await cookie(asUser)})));
    const post = async (overrides = {}, asUser = admin) =>
        parse(await emailPost(buildEvent("POST", {body: {...target, email: typo.email, ...overrides}, headers: await cookie(asUser)})));

    const sentMessages = () => fetch.mock.calls.map(([, options]) => JSON.parse(options.body));
    const rejectSend = () => fetch.mockResolvedValueOnce({
        ok: false, status: 422, text: async () => JSON.stringify({ErrorCode: 300, Message: "Invalid 'To' address"}),
    });

    it("returns 403 for a non-admin", async () => {
        expect((await get(optionsGet, target, sam)).status).toBe(403);
        expect((await get(previewGet, target, sam)).status).toBe(403);
        expect((await post({}, sam)).status).toBe(403);
        expect(fetch).not.toHaveBeenCalled();
    });

    it("returns 404 for an unknown user", async () => {
        const missing = {...target, userId: "a".repeat(24)};
        for (const response of [await get(optionsGet, missing), await get(previewGet, missing), await post(missing)]) {
            expect(response).toEqual({status: 404, body: {error: "User not found"}});
        }
    });

    describe("options", () => {
        it("returns the user and the emails that can be resent", async () => {
            const {status, body} = await get(optionsGet, {userId: target.userId});
            expect(status).toBe(200);
            expect(body.user).toEqual({_id: target.userId, name: "Jane", email: "jane@gmial.com"});
            expect(body.exchanges).toEqual([{
                exchangeId: "ex-1", createdAt: exchange.createdAt.toISOString(), mode: "secret-santa", organizerName: "Sam",
                templates: [{name: "secret-santa", label: "Recipient assignment"}],
            }]);
        });
    });

    describe("preview", () => {
        it("returns the subject and rendered html", async () => {
            const {status, body} = await get(previewGet, target);
            expect(status).toBe(200);
            expect(body.subject).toBe("Your gift exchange recipient name has arrived!");
            expect(body.html).toContain("Greetings, Jane!");
            expect(body.html).toContain("Sam!");
            expect(body).not.toHaveProperty("correction");
        });

        it("reports the correction without changing anything", async () => {
            await seedUsers(db, jane);
            const {body} = await get(previewGet, {...target, email: " Jane@Gmail.com "});
            expect(body.correction).toEqual({action: "merge", exchangeCount: 1, existingName: "Jane Doe"});
            expect(await findUser(db, {_id: typo._id})).toEqual(typo);
            expect(await findUser(db, {_id: jane._id})).toEqual(jane);
        });

        it("returns 400 for an invalid proposed address", async () => {
            expect((await get(previewGet, {...target, email: "not-an-email"})).status).toBe(400);
        });

        it("returns 404 when the email can't be rebuilt", async () => {
            expect(await get(previewGet, {...target, template: "results-summary"})).toEqual({
                status: 404, body: {error: "That email can't be rebuilt from this exchange"},
            });
        });
    });

    describe("post", () => {
        it("sends to the saved address without changing the user", async () => {
            const {status, body} = await post();
            expect(status).toBe(200);
            expect(body).toEqual({success: true, userId: target.userId, email: "jane@gmial.com", correction: "none"});
            expect(sentMessages().map(m => m.To)).toEqual(["jane@gmial.com"]);
            expect(await findUser(db, {_id: typo._id})).toEqual(typo);
        });

        it("corrects the address, then sends to the new one", async () => {
            const {body} = await post({email: "jane@gmail.com"});
            expect(body).toEqual({success: true, userId: target.userId, email: "jane@gmail.com", correction: "update"});
            expect((await findUser(db, {_id: typo._id})).email).toBe("jane@gmail.com");
            expect(sentMessages().map(m => m.To)).toEqual(["jane@gmail.com"]);
        });

        it("logs the correction and the send", async () => {
            await post({email: "jane@gmail.com"});
            const common = {adminId: admin._id.toString(), userId: target.userId, exchangeId: "ex-1", template: "secret-santa"};
            expect(logger.info).toHaveBeenCalledWith("Admin corrected email", expect.objectContaining({...common, oldEmail: "jane@gmial.com", newEmail: "jane@gmail.com"}));
            expect(logger.info).toHaveBeenCalledWith("Admin resent email", expect.objectContaining(common));
        });

        it("sends exactly the html the preview returned", async () => {
            const preview = await get(previewGet, target);
            await post();
            expect(sentMessages()[0]).toMatchObject({Subject: preview.body.subject, HtmlBody: preview.body.html});
        });

        it("returns 409 for an unconfirmed merge and changes nothing", async () => {
            await seedUsers(db, jane);
            expect(await post({email: "jane@gmail.com"})).toEqual({
                status: 409, body: {error: "That address already has an account. Confirm to merge them."},
            });
            expect(fetch).not.toHaveBeenCalled();
            expect(await findUser(db, {_id: typo._id})).toEqual(typo);
            expect(await findUser(db, {_id: jane._id})).toEqual(jane);
        });

        it("merges and sends when confirmed", async () => {
            await seedUsers(db, jane);
            const {status, body} = await post({email: "jane@gmail.com", confirmedMerge: true});
            expect(status).toBe(200);
            expect(body).toEqual({success: true, userId: jane._id.toString(), email: "jane@gmail.com", correction: "merge"});
            expect(await findUser(db, {_id: typo._id})).toBeNull();
            expect((await findExchange(db, {exchangeId: "ex-1"})).participants).toEqual([jane._id, sam._id]);
            expect(sentMessages()[0].HtmlBody).toContain("Sam!");
        });

        it("returns 409 with the reason when refused", async () => {
            await seedUsers(db, jane);
            await seedExchange(db, makeExchange({participants: [typo._id, jane._id]}));
            expect(await post({email: "jane@gmail.com", confirmedMerge: true})).toEqual({
                status: 409, body: {error: "Both accounts are in the same exchange, so they can't be merged."},
            });
            expect(fetch).not.toHaveBeenCalled();
        });

        it("changes nothing when the email can't be rebuilt", async () => {
            expect((await post({template: "results-summary", email: "jane@gmail.com"})).status).toBe(404);
            expect(await findUser(db, {_id: typo._id})).toEqual(typo);
        });

        it("asks to confirm a merge when the address is taken while updating", async () => {
            await db.collection("users").createIndex({email: 1}, {unique: true});
            const realCollection = db.collection.bind(db);
            // Jane signs up just after the check for an existing account finds none.
            const spy = vi.spyOn(db, "collection").mockImplementation(name => {
                const col = realCollection(name);
                const findOne = col.findOne.bind(col);
                col.findOne = async (query, ...rest) => {
                    const found = await findOne(query, ...rest);
                    if (name === "users" && query.email === "jane@gmail.com" && !found) await realCollection("users").insertOne({...jane});
                    return found;
                };
                return col;
            });
            try {
                expect(await post({email: "jane@gmail.com"})).toEqual({
                    status: 409, body: {error: "That address already has an account. Confirm to merge them."},
                });
                expect(fetch).not.toHaveBeenCalled();
            } finally {
                spy.mockRestore();
                await db.collection("users").dropIndexes();
            }
        });

        it("keeps the correction and returns Postmark's reason when the send fails", async () => {
            rejectSend();
            expect(await post({email: "jane@gmail.com"})).toEqual({
                status: 502,
                body: {error: "Invalid 'To' address", userId: target.userId, email: "jane@gmail.com", correction: "update"},
            });
            expect((await findUser(db, {_id: typo._id})).email).toBe("jane@gmail.com");
            expect(logger.warn).toHaveBeenCalledWith("Admin resend failed", expect.objectContaining({userId: target.userId}));
            expect(logger.error).not.toHaveBeenCalled();
        });

        it("can finish an interrupted merge by sending again", async () => {
            await seedUsers(db, jane);
            const realCollection = db.collection.bind(db);
            const spy = vi.spyOn(db, "collection").mockImplementation(name => {
                const col = realCollection(name);
                if (name === "users") col.deleteOne = async () => { throw new Error("connection lost"); };
                return col;
            });
            const request = {email: "jane@gmail.com", confirmedMerge: true};
            const interrupted = await post(request);
            spy.mockRestore();
            expect(interrupted.status).toBe(500);
            expect(await findUser(db, {_id: typo._id})).not.toBeNull();

            const preview = await get(previewGet, {...target, email: "jane@gmail.com"});
            expect(preview).toMatchObject({status: 200, body: {correction: {action: "merge"}}});
            expect(preview.body.html).toContain("Greetings, Jane!");
            expect(await post(request)).toMatchObject({status: 200, body: {userId: jane._id.toString(), correction: "merge"}});
            expect(await findUser(db, {_id: typo._id})).toBeNull();
            expect(sentMessages().map(m => m.To)).toEqual(["jane@gmail.com"]);
        });

        it("logs which account a merge deleted and the name it replaced", async () => {
            await seedUsers(db, jane);
            await post({email: "jane@gmail.com", confirmedMerge: true});
            expect(logger.info).toHaveBeenCalledWith("Admin corrected email", expect.objectContaining({
                userId: jane._id.toString(), deletedUserId: target.userId, replacedName: "Jane Doe",
            }));
        });

        it("can be retried with the returned userId after a merge whose send failed", async () => {
            await seedUsers(db, jane);
            rejectSend();
            const failed = await post({email: "jane@gmail.com", confirmedMerge: true});
            expect(failed.status).toBe(502);
            const retried = await post({userId: failed.body.userId, email: failed.body.email});
            expect(retried).toMatchObject({status: 200, body: {correction: "none", userId: jane._id.toString()}});
        });
    });
});
