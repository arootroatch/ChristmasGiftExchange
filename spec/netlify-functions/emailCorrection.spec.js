import {describe, it, expect, beforeAll, afterAll, afterEach} from "vitest";
import {setupMongo, teardownMongo, cleanCollections} from "../shared/mongoSetup.js";
import {
    makeUser, makeExchange, makeLinkExchange, makeResultsExchange,
    seedUsers, seedExchange, seedLinkExchange, seedResultsExchange, findUser, findExchange,
} from "../shared/testData.js";

const item = (url, title) => ({url, title, price: 0});

describe("emailCorrection", () => {
    let db, mongo, planEmailCorrection, applyEmailCorrection, originalAdmin;

    const typo = makeUser({name: "Jane D", email: "jane@gmial.com"});
    const jane = makeUser({name: "Jane", email: "jane@gmail.com"});
    const sam = makeUser({name: "Sam", email: "sam@test.com"});
    const newEmail = "jane@gmail.com";

    beforeAll(async () => {
        originalAdmin = process.env.ADMIN_EMAIL;
        process.env.ADMIN_EMAIL = "admin@test.com";
        mongo = await setupMongo();
        ({db} = mongo);
        ({planEmailCorrection, applyEmailCorrection} = await import("../../netlify/shared/emailCorrection.mjs"));
    });

    afterEach(() => cleanCollections(db, "users", "exchanges", "linkExchanges", "resultsExchanges"));

    afterAll(async () => {
        if (originalAdmin === undefined) delete process.env.ADMIN_EMAIL;
        else process.env.ADMIN_EMAIL = originalAdmin;
        await teardownMongo(mongo);
    });

    const exchangeWith = (user, overrides = {}) => makeExchange({
        organizer: user._id,
        participants: [user._id, sam._id],
        assignments: [{giverId: user._id, recipientId: sam._id}, {giverId: sam._id, recipientId: user._id}],
        houses: [{name: "Family", members: [sam._id, user._id]}, {name: "Empty", members: []}],
        ...overrides,
    });

    async function correct(user, email = newEmail) {
        return applyEmailCorrection(user, email, await planEmailCorrection(user, email));
    }

    it("plans nothing when only case or spaces differ", async () => {
        await seedUsers(db, typo);
        const plan = await planEmailCorrection(typo, "  JANE@Gmial.com ");
        expect(plan.action).toBe("none");
        expect(await applyEmailCorrection(typo, "  JANE@Gmial.com ", plan)).toEqual(typo);
    });

    it("updates the email in place and leaves exchanges untouched", async () => {
        await seedUsers(db, typo, sam);
        const exchange = exchangeWith(typo);
        await seedExchange(db, exchange);
        const updated = await correct(typo, " Jane@Gmail.com ");
        expect(updated).toEqual({...typo, email: newEmail});
        expect(await findUser(db, {_id: typo._id})).toEqual({...typo, email: newEmail});
        expect(await findExchange(db, {exchangeId: exchange.exchangeId})).toEqual(exchange);
    });

    it("plans a merge when the address has an account, without writing anything", async () => {
        await seedUsers(db, typo, jane);
        const plan = await planEmailCorrection(typo, newEmail);
        expect(plan.action).toBe("merge");
        expect(plan.existingUser).toEqual(jane);
        expect(await db.collection("users").find().toArray()).toEqual([typo, jane]);
    });

    it("moves every reference to the surviving account and deletes the mistyped one", async () => {
        await seedUsers(db, typo, jane, sam);
        const mine = exchangeWith(typo);
        const unrelated = exchangeWith(sam, {participants: [sam._id], assignments: [], houses: [{name: "H", members: [sam._id]}]});
        const link = makeLinkExchange({organizer: typo._id});
        const results = makeResultsExchange({organizer: typo._id});
        await seedExchange(db, mine);
        await seedExchange(db, unrelated);
        await seedLinkExchange(db, link);
        await seedResultsExchange(db, results);

        const survivor = await correct(typo);

        expect(survivor._id).toEqual(jane._id);
        expect(survivor.email).toBe(newEmail);
        expect(await findUser(db, {_id: typo._id})).toBeNull();
        expect(await findExchange(db, {exchangeId: mine.exchangeId})).toEqual({
            ...exchangeWith(jane), _id: mine._id, exchangeId: mine.exchangeId, createdAt: mine.createdAt,
        });
        expect(await findExchange(db, {exchangeId: unrelated.exchangeId})).toEqual(unrelated);
        expect((await db.collection("linkExchanges").findOne()).organizer).toEqual(jane._id);
        expect((await db.collection("resultsExchanges").findOne()).organizer).toEqual(jane._id);
    });

    it("combines wishlists by url, keeps the survivor's entry, and takes the mistyped account's name", async () => {
        await seedUsers(db,
            {...typo, currency: "CAD", wishItems: [item("https://a.test", "typo A"), item("https://b.test", "B")], wishlists: [{url: "https://l.test", title: "L"}]},
            {...jane, wishItems: [item("https://a.test", "survivor A")]});
        const survivor = await correct(await findUser(db, {_id: typo._id}));
        expect(survivor).toEqual({
            _id: jane._id,
            name: "Jane D",
            email: newEmail,
            currency: "CAD",
            wishItems: [item("https://a.test", "survivor A"), item("https://b.test", "B")],
            wishlists: [{url: "https://l.test", title: "L"}],
        });
        expect(await findUser(db, {_id: jane._id})).toEqual(survivor);
    });

    it("can finish a merge that stopped before the delete", async () => {
        const typoWithItem = {...typo, wishItems: [item("https://b.test", "B")]};
        await seedUsers(db, typoWithItem, jane, sam);
        await seedExchange(db, exchangeWith(typo));
        await correct(typoWithItem);
        await seedUsers(db, typoWithItem);
        const survivor = await correct(typoWithItem);
        expect(survivor.wishItems).toEqual([item("https://b.test", "B")]);
        expect(await db.collection("users").countDocuments({name: "Jane D"})).toBe(1);
    });

    it("merges when an older exchange is missing fields", async () => {
        await seedUsers(db, typo, jane, sam);
        const {houses: _houses, assignments: _assignments, ...bare} = exchangeWith(typo);
        const noMembers = exchangeWith(typo, {houses: [{name: "H"}]});
        await seedExchange(db, bare);
        await seedExchange(db, noMembers);
        await correct(typo);
        expect(await findUser(db, {_id: typo._id})).toBeNull();
        expect(await findExchange(db, {exchangeId: bare.exchangeId})).toEqual({...bare, organizer: jane._id, participants: [jane._id, sam._id]});
        expect(await findExchange(db, {exchangeId: noMembers.exchangeId})).toMatchObject({participants: [jane._id, sam._id], houses: [{name: "H"}]});
    });

    it("refuses when both accounts take part in the same exchange", async () => {
        await seedUsers(db, typo, jane);
        await seedExchange(db, makeExchange({participants: [typo._id, jane._id]}));
        const plan = await planEmailCorrection(typo, newEmail);
        expect(plan).toMatchObject({action: "refuse", reason: "Both accounts are in the same exchange, so they can't be merged."});
        await expect(applyEmailCorrection(typo, newEmail, plan)).rejects.toThrow("Both accounts are in the same exchange");
        expect(await db.collection("users").countDocuments()).toBe(2);
    });

    it("allows a merge when one organized the exchange the other is in", async () => {
        await seedUsers(db, typo, jane, sam);
        await seedExchange(db, exchangeWith(typo, {organizer: jane._id}));
        expect((await planEmailCorrection(typo, newEmail)).action).toBe("merge");
    });

    it("refuses to change the admin's address", async () => {
        const admin = makeUser({email: "admin@test.com"});
        await seedUsers(db, admin);
        expect(await planEmailCorrection(admin, newEmail)).toMatchObject({
            action: "refuse", reason: "The admin account's address can't be changed here.",
        });
    });

    it("counts exchanges across all three collections", async () => {
        await seedUsers(db, typo, sam);
        await seedExchange(db, exchangeWith(typo));
        await seedExchange(db, exchangeWith(typo, {organizer: sam._id}));
        await seedExchange(db, makeExchange({participants: [sam._id]}));
        await seedLinkExchange(db, makeLinkExchange({organizer: typo._id}));
        await seedResultsExchange(db, makeResultsExchange({organizer: typo._id}));
        expect((await planEmailCorrection(typo, newEmail)).exchangeCount).toBe(4);
    });
});
