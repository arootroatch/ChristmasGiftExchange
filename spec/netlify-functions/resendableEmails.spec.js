import {describe, it, expect, beforeAll, beforeEach, afterAll, afterEach} from "vitest";
import {ObjectId} from "mongodb";
import {setupMongo, teardownMongo, cleanCollections} from "../shared/mongoSetup.js";
import {
    alex, whitney, hunter, threePersonSecretSanta, threePersonExchange,
    makeUser, makeExchange, makeLinkExchange, makeResultsExchange,
    seedUsers, seedExchange, seedLinkExchange, seedResultsExchange,
} from "../shared/testData.js";

const templateNames = option => option.templates.map(t => t.name);

describe("resendableEmails", () => {
    let db, mongo, listResendOptions, buildResendEmail, originalUrl;

    beforeAll(async () => {
        originalUrl = process.env.URL;
        process.env.URL = "https://example.test";
        mongo = await setupMongo();
        ({db} = mongo);
        ({listResendOptions, buildResendEmail} = await import("../../netlify/shared/resendableEmails.mjs"));
    });

    beforeEach(() => seedUsers(db, alex, whitney, hunter));

    afterEach(() => cleanCollections(db, "users", "exchanges", "linkExchanges", "resultsExchanges"));

    afterAll(async () => {
        if (originalUrl === undefined) delete process.env.URL;
        else process.env.URL = originalUrl;
        await teardownMongo(mongo);
    });

    const secretSanta = {exchangeId: "three-person-secret-santa", mode: "secret-santa"};

    describe("buildResendEmail", () => {
        it("builds the assignment email from the user's own assignment", async () => {
            await seedExchange(db, {...threePersonSecretSanta});
            expect(await buildResendEmail({user: whitney, ...secretSanta, template: "secret-santa"})).toEqual({
                templateName: "secret-santa",
                subject: "Your gift exchange recipient name has arrived!",
                parameters: {name: "Whitney", recipient: "Hunter"},
            });
        });

        it("picks the recipient by ID when two participants share a name", async () => {
            const samA = makeUser({name: "Sam", email: "sam-a@test.com"});
            const samB = makeUser({name: "Sam", email: "sam-b@test.com"});
            await seedUsers(db, samA, samB);
            const exchange = makeExchange({
                participants: [samA._id, samB._id, whitney._id, hunter._id],
                assignments: [
                    {giverId: samA._id, recipientId: whitney._id},
                    {giverId: samB._id, recipientId: hunter._id},
                ],
            });
            await seedExchange(db, exchange);
            const email = await buildResendEmail({user: samB, exchangeId: exchange.exchangeId, mode: "quick-match", template: "secret-santa"});
            expect(email.parameters.recipient).toBe("Hunter");
        });

        it("includes every assignment and the organizer guide in the results summary", async () => {
            await seedExchange(db, {...threePersonSecretSanta});
            const email = await buildResendEmail({user: alex, ...secretSanta, template: "results-summary"});
            expect(email.subject).toBe("Your Gift Exchange Results");
            expect(email.parameters.name).toBe("Alex");
            expect(email.parameters.assignments).toEqual([
                {giver: "Alex", recipient: "Whitney"},
                {giver: "Whitney", recipient: "Hunter"},
                {giver: "Hunter", recipient: "Alex"},
            ]);
            expect(email.parameters.organizerGuide).toMatchObject({mode: "secret-santa", participantCount: 3});
        });

        it("includes the draw link in a link exchange's guide", async () => {
            const exchange = makeLinkExchange({
                organizer: alex._id,
                participants: [{name: "A", recipient: "B", hasDrawn: false}, {name: "B", recipient: "A", hasDrawn: false}],
            });
            await seedLinkExchange(db, exchange);
            const email = await buildResendEmail({user: alex, exchangeId: exchange.exchangeId, mode: "link", template: "organizer-guide"});
            expect(email.subject).toBe("Your Names from a Hat link is ready to share");
            expect(email.parameters).toMatchObject({
                participantCount: 2,
                drawUrl: `https://example.test/draw?id=${exchange.exchangeId}`,
            });
        });

        it("returns null when the email doesn't fit the user or the exchange", async () => {
            await seedExchange(db, {...threePersonSecretSanta});
            const outsider = makeUser({email: "outsider@test.com"});
            const build = args => buildResendEmail({user: alex, ...secretSanta, template: "secret-santa", ...args});
            expect(await build({user: outsider})).toBeNull();
            expect(await build({user: whitney, template: "results-summary"})).toBeNull();
            expect(await build({user: whitney, template: "organizer-guide"})).toBeNull();
            expect(await build({template: "verification-code"})).toBeNull();
            expect(await build({mode: "quick-match"})).toBeNull();
            expect(await build({mode: "nonsense"})).toBeNull();
            expect(await build({exchangeId: "missing"})).toBeNull();
        });
    });

    describe("listResendOptions", () => {
        it("offers a participant only the assignment email", async () => {
            await seedExchange(db, {...threePersonSecretSanta});
            expect(await listResendOptions(whitney)).toEqual([{
                exchangeId: "three-person-secret-santa",
                createdAt: threePersonSecretSanta.createdAt,
                mode: "secret-santa",
                organizerName: "Alex",
                templates: [{name: "secret-santa", label: "Recipient assignment"}],
            }]);
        });

        it("offers an organizer who also takes part all three", async () => {
            await seedExchange(db, {...threePersonExchange});
            const [option] = await listResendOptions(alex);
            expect(option.mode).toBe("quick-match");
            expect(option.templates).toEqual([
                {name: "secret-santa", label: "Recipient assignment"},
                {name: "results-summary", label: "Results summary"},
                {name: "organizer-guide", label: "Organizer guide"},
            ]);
        });

        it("lists exchanges from all three collections newest first", async () => {
            await seedExchange(db, {...threePersonSecretSanta, createdAt: new Date("2025-12-02")});
            await seedLinkExchange(db, makeLinkExchange({organizer: alex._id, createdAt: new Date("2025-12-03")}));
            await seedResultsExchange(db, makeResultsExchange({organizer: alex._id, createdAt: new Date("2025-12-01")}));
            const options = await listResendOptions(alex);
            expect(options.map(o => o.mode)).toEqual(["link", "secret-santa", "results-only"]);
            expect(templateNames(options[0])).toEqual(["organizer-guide"]);
            expect(templateNames(options[2])).toEqual(["results-summary"]);
        });

        it("uses mode to tell apart exchanges that share an exchangeId", async () => {
            const exchangeId = "shared-id";
            await seedLinkExchange(db, makeLinkExchange({exchangeId, organizer: alex._id}));
            await seedResultsExchange(db, makeResultsExchange({exchangeId, organizer: alex._id, assignments: [{giver: "A", recipient: "B"}]}));
            expect((await listResendOptions(alex)).map(o => o.mode).sort()).toEqual(["link", "results-only"]);
            const guide = await buildResendEmail({user: alex, exchangeId, mode: "link", template: "organizer-guide"});
            const summary = await buildResendEmail({user: alex, exchangeId, mode: "results-only", template: "results-summary"});
            expect(guide.parameters.mode).toBe("link");
            expect(summary.parameters.assignments).toEqual([{giver: "A", recipient: "B"}]);
            expect(summary.parameters.organizerGuide.mode).toBe("results-only");
        });

        it("does not offer or build the assignment when the recipient's record is missing", async () => {
            const exchange = makeExchange({
                participants: [whitney._id],
                assignments: [{giverId: whitney._id, recipientId: new ObjectId()}],
            });
            await seedExchange(db, exchange);
            expect(await listResendOptions(whitney)).toEqual([]);
            expect(await buildResendEmail({user: whitney, exchangeId: exchange.exchangeId, mode: "quick-match", template: "secret-santa"})).toBeNull();
        });
    });
});
