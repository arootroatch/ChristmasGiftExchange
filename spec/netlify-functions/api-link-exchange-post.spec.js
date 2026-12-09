import {afterAll, afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import {Collection} from 'mongodb';
import {setupMongo, teardownMongo, cleanCollections} from '../shared/mongoSetup.js';
import {makeUser, seedUsers} from '../shared/testData.js';
import {authCookie, viewAsCookie, buildEvent} from '../shared/specHelper.js';

vi.mock('../../netlify/shared/logger.mjs');
import {logger} from '../../netlify/shared/logger.mjs';

describe('api-link-exchange-post', () => {
    let db, handler, mongo, mockFetch;
    const postPath = '/.netlify/functions/api-link-exchange-post';

    beforeAll(async () => {
        mongo = await setupMongo();
        ({db} = mongo);
        process.env.URL = 'https://test.netlify.app';
        process.env.JWT_SECRET = 'test-secret';
        process.env.POSTMARK_SERVER_TOKEN = 'test-postmark-token';
        process.env.CONTEXT = 'production';
        mockFetch = vi.fn().mockResolvedValue({ok: true, json: () => Promise.resolve({})});
        vi.stubGlobal('fetch', mockFetch);
        const module = await import('../../netlify/functions/api-link-exchange-post.mjs');
        handler = module.handler;
    });

    afterEach(async () => {
        await cleanCollections(db, 'users', 'linkExchanges', 'rateLimits');
        mockFetch.mockClear();
    });

    afterAll(async () => {
        delete process.env.URL;
        delete process.env.JWT_SECRET;
        delete process.env.POSTMARK_SERVER_TOKEN;
        delete process.env.CONTEXT;
        vi.unstubAllGlobals();
        await teardownMongo(mongo);
    });

    const validExchangeId = '55eacc44-5530-4d2b-92b7-19c375e70903';

    const payload = {
        exchangeId: validExchangeId,
        houses: [{id: 'house1', name: 'Group 1', members: ['Alex', 'Whitney']}],
        participants: [
            {name: 'Alex', recipient: 'Whitney'},
            {name: 'Whitney', recipient: 'Alex'},
        ],
    };

    it('returns 405 for non-POST requests', async () => {
        const response = await handler(buildEvent('GET', {path: postPath}));
        expect(response.statusCode).toBe(405);
    });

    it('returns 403 and creates no exchange while admin is viewing as a user', async () => {
        process.env.ADMIN_EMAIL = 'admin@test.com';
        try {
            const admin = makeUser({name: 'Admin', email: 'admin@test.com'});
            const target = makeUser({name: 'Target', email: 'target@test.com'});
            await seedUsers(db, admin, target);
            const event = buildEvent('POST', {body: payload, path: postPath, headers: {cookie: await viewAsCookie(admin._id, target._id)}});
            const response = await handler(event);

            expect(response.statusCode).toBe(403);
            expect(JSON.parse(response.body).error).toBe('View-only mode');
            expect(await db.collection('linkExchanges').countDocuments()).toBe(0);
        } finally {
            delete process.env.ADMIN_EMAIL;
        }
    });

    it('creates the exchange with hasDrawn false for every participant, no auth required', async () => {
        const event = buildEvent('POST', {body: payload, path: postPath});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        expect(JSON.parse(response.body).exchangeId).toBe(validExchangeId);

        const doc = await db.collection('linkExchanges').findOne({exchangeId: validExchangeId});
        expect(doc.participants).toHaveLength(2);
        expect(doc.participants.every(p => p.hasDrawn === false)).toBe(true);
        expect(doc.participants.find(p => p.name === 'Alex').recipient).toBe('Whitney');
        expect(doc.houses).toEqual([{name: 'Group 1', members: ['Alex', 'Whitney']}]);
        expect(doc.organizer).toBeUndefined();
    });

    it('attaches organizer when a valid session cookie is present', async () => {
        const organizer = makeUser({email: 'organizer@test.com'});
        await seedUsers(db, organizer);
        const cookie = await authCookie(organizer._id);

        const event = buildEvent('POST', {body: payload, path: postPath, headers: {cookie}});
        await handler(event);

        const doc = await db.collection('linkExchanges').findOne({exchangeId: validExchangeId});
        expect(doc.organizer.equals(organizer._id)).toBe(true);
    });

    describe('saving for the organizer', () => {
        const guideEmails = () => mockFetch.mock.calls
            .filter(([url]) => url === 'https://api.postmarkapp.com/email')
            .map(([, init]) => JSON.parse(init.body));

        async function postSignedIn(body) {
            const organizer = makeUser({name: 'Organizer', email: 'organizer@test.com'});
            await seedUsers(db, organizer);
            const cookie = await authCookie(organizer._id);
            await handler(buildEvent('POST', {body, path: postPath, headers: {cookie}}));
            return organizer;
        }

        const findDoc = () => db.collection('linkExchanges').findOne({exchangeId: validExchangeId});

        it('saveForOrganizer true: links the organizer and sends a guide with the share link', async () => {
            const organizer = await postSignedIn({...payload, saveForOrganizer: true});

            expect((await findDoc()).organizer.equals(organizer._id)).toBe(true);
            const emails = guideEmails();
            expect(emails).toHaveLength(1);
            expect(emails[0].To).toBe('organizer@test.com');
            expect(emails[0].Subject).toBe('Your Names from a Hat link is ready to share');
            expect(emails[0].HtmlBody).toContain(`href="https://test.netlify.app/draw?id=${validExchangeId}"`);
            expect(emails[0].HtmlBody).toContain('Thanks for organizing a Names from a Hat draw for your group of 2!');
        });

        it('saveForOrganizer false: does not link a signed-in organizer or email them', async () => {
            await postSignedIn({...payload, saveForOrganizer: false});

            expect((await findDoc()).organizer).toBeUndefined();
            expect(guideEmails()).toHaveLength(0);
        });

        it('sends no guide without a session', async () => {
            await handler(buildEvent('POST', {body: {...payload, saveForOrganizer: true}, path: postPath}));

            expect((await findDoc()).organizer).toBeUndefined();
            expect(guideEmails()).toHaveLength(0);
        });
    });

    describe('resubmitting an exchangeId that is already saved', () => {
        // e.g. the first response was lost and the organizer clicked again
        it('returns 200 for the same draw and keeps a single document', async () => {
            await handler(buildEvent('POST', {body: payload, path: postPath}));
            const response = await handler(buildEvent('POST', {body: payload, path: postPath}));

            expect(response.statusCode).toBe(200);
            expect(JSON.parse(response.body).exchangeId).toBe(validExchangeId);
            expect(await db.collection('linkExchanges').countDocuments()).toBe(1);
        });

        it('returns 200 when a concurrent identical request wins the insert race', async () => {
            await db.collection('linkExchanges').createIndex({exchangeId: 1}, {unique: true});
            try {
                await handler(buildEvent('POST', {body: payload, path: postPath}));
                // The racing request's existence check ran before the first insert landed
                const findSpy = vi.spyOn(Collection.prototype, 'findOne').mockResolvedValueOnce(null);
                const response = await handler(buildEvent('POST', {body: payload, path: postPath}));
                findSpy.mockRestore();

                expect(response.statusCode).toBe(200);
                expect(await db.collection('linkExchanges').countDocuments()).toBe(1);
            } finally {
                await db.collection('linkExchanges').dropIndex('exchangeId_1');
            }
        });

        it('returns 409 and keeps the saved draw when the participants differ', async () => {
            await handler(buildEvent('POST', {body: payload, path: postPath}));
            const differentDraw = {...payload, participants: [
                {name: 'Alex', recipient: 'Hunter'},
                {name: 'Hunter', recipient: 'Alex'},
            ]};
            const response = await handler(buildEvent('POST', {body: differentDraw, path: postPath}));

            expect(response.statusCode).toBe(409);
            const doc = await db.collection('linkExchanges').findOne({exchangeId: validExchangeId});
            expect(doc.participants.map(p => p.name)).toEqual(['Alex', 'Whitney']);
        });
    });

    it('rejects duplicate participant names', async () => {
        const event = buildEvent('POST', {
            body: {...payload, participants: [{name: 'Alex', recipient: 'Alex'}, {name: 'Alex', recipient: 'Alex'}]},
            path: postPath,
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('rejects a recipient that does not match any participant name', async () => {
        const event = buildEvent('POST', {
            body: {...payload, participants: [{name: 'Alex', recipient: 'Ghost'}, {name: 'Whitney', recipient: 'Alex'}]},
            path: postPath,
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns 400 for missing required fields', async () => {
        const event = buildEvent('POST', {body: {houses: []}, path: postPath});
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('rejects a non-UUID exchangeId', async () => {
        const event = buildEvent('POST', {body: {...payload, exchangeId: 'link-exchange-123'}, path: postPath});
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('rejects an oversized participant name', async () => {
        const oversizedName = 'A'.repeat(201);
        const event = buildEvent('POST', {
            body: {...payload, participants: [{name: oversizedName, recipient: oversizedName}]},
            path: postPath,
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('logs info when a link exchange is created', async () => {
        await handler(buildEvent('POST', {body: payload, path: postPath}));
        expect(vi.mocked(logger.info)).toHaveBeenCalledWith('Link exchange created', expect.objectContaining({exchangeId: validExchangeId, participantCount: 2}));
    });
});
