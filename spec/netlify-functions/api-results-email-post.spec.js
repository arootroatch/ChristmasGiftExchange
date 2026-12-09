import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {setupMongo, teardownMongo, cleanCollections} from '../shared/mongoSetup.js';
import {makeUser, makeExchange, alex, whitney, hunter, seedUsers, seedExchange} from '../shared/testData.js';
import {authCookie, buildEvent} from '../shared/specHelper.js';

describe('api-results-email-post', () => {
    let db, handler, mongo, mockFetch;

    let otherUser;
    let exchange;

    beforeAll(async () => {
        mongo = await setupMongo();
        ({db} = mongo);

        process.env.URL = 'https://test.netlify.app';
        process.env.POSTMARK_SERVER_TOKEN = 'test-postmark-token';
        process.env.CONTEXT = 'production';
        process.env.JWT_SECRET = 'test-secret';

        mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve([]),
        });
        vi.stubGlobal('fetch', mockFetch);

        const module = await import('../../netlify/functions/api-results-email-post.mjs');
        handler = module.handler;
    });

    beforeEach(async () => {
        mockFetch.mockClear();

        otherUser = makeUser({name: 'Stranger', email: 'stranger@test.com'});

        await seedUsers(db, alex, otherUser, whitney, hunter);

        exchange = makeExchange({
            organizer: alex._id,
            assignments: [
                {giverId: alex._id, recipientId: whitney._id},
                {giverId: whitney._id, recipientId: hunter._id},
                {giverId: hunter._id, recipientId: alex._id},
            ],
        });
        await seedExchange(db, exchange);
    });

    afterEach(async () => {
        await cleanCollections(db, 'users', 'exchanges', 'resultsExchanges', 'rateLimits');
    });

    afterAll(async () => {
        vi.unstubAllGlobals();
        delete process.env.URL;
        delete process.env.POSTMARK_SERVER_TOKEN;
        delete process.env.CONTEXT;
        delete process.env.JWT_SECRET;
        await teardownMongo(mongo);
    });

    it('returns 405 for non-POST requests', async () => {
        const event = buildEvent('GET');
        const response = await handler(event);
        expect(response.statusCode).toBe(405);
    });

    it('returns 401 for missing cookie', async () => {
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}});
        const response = await handler(event);
        expect(response.statusCode).toBe(401);
    });

    it('returns 400 when neither exchangeId nor assignments is provided', async () => {
        const event = buildEvent('POST', {body: {}, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns 404 for non-existent exchangeId', async () => {
        const event = buildEvent('POST', {body: {exchangeId: 'non-existent'}, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);
        expect(response.statusCode).toBe(404);
    });

    it('returns 403 when authenticated user is not the organizer', async () => {
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(otherUser._id)}});
        const response = await handler(event);
        expect(response.statusCode).toBe(403);
    });

    it('sends results email to organizer using server-side data', async () => {
        mockFetch.mockResolvedValueOnce({ok: true, json: () => Promise.resolve([])});
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        expect(mockFetch).toHaveBeenCalledTimes(1);

        const fetchCall = mockFetch.mock.calls[0];
        const body = JSON.parse(fetchCall[1].body);
        expect(body.To).toBe('alex@test.com');
        expect(body.HtmlBody).toContain('Alex');
        expect(body.HtmlBody).toContain('Whitney');
        expect(body.HtmlBody).toContain('Hunter');
    });

    it('sends results email using client-sent assignments', async () => {
        mockFetch.mockResolvedValueOnce({ok: true, json: () => Promise.resolve([])});
        const assignments = [
            {giver: 'Alex', recipient: 'Whitney'},
            {giver: 'Whitney', recipient: 'Hunter'},
            {giver: 'Hunter', recipient: 'Alex'},
        ];
        const event = buildEvent('POST', {
            body: {assignments},
            headers: {cookie: await authCookie(alex._id)},
        });
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        expect(mockFetch).toHaveBeenCalledTimes(1);

        const fetchCall = mockFetch.mock.calls[0];
        const body = JSON.parse(fetchCall[1].body);
        expect(body.To).toBe('alex@test.com');
        expect(body.HtmlBody).toContain('Alex');
        expect(body.HtmlBody).toContain('Whitney');
        expect(body.HtmlBody).toContain('Hunter');
    });

    describe('saving the exchange for the organizer', () => {
        const exchangeId = '55eacc44-5530-4d2b-92b7-19c375e70903';
        const assignments = [
            {giver: 'Alex', recipient: 'Whitney'},
            {giver: 'Whitney', recipient: 'Hunter'},
            {giver: 'Hunter', recipient: 'Alex'},
        ];
        const saveBody = {
            exchangeId,
            isSecretSanta: true,
            houses: [{name: 'Family', members: ['Alex', 'Whitney']}],
            assignments,
        };

        async function post(body = saveBody, userId = alex._id) {
            return handler(buildEvent('POST', {body, headers: {cookie: await authCookie(userId)}}));
        }

        const savedDoc = () => db.collection('resultsExchanges').findOne({exchangeId});
        const sentEmails = () => mockFetch.mock.calls.map(([, init]) => JSON.parse(init.body));

        it('saves names, households and matches under the organizer', async () => {
            const response = await post();

            expect(response.statusCode).toBe(200);
            const doc = await savedDoc();
            expect(doc.organizer.equals(alex._id)).toBe(true);
            expect(doc.isSecretSanta).toBe(true);
            expect(doc.participants).toEqual(['Alex', 'Whitney', 'Hunter']);
            expect(doc.houses).toEqual([{name: 'Family', members: ['Alex', 'Whitney']}]);
            expect(doc.assignments).toEqual(assignments);
            expect(doc.createdAt).toBeInstanceOf(Date);
        });

        it('sends one results email that includes the organizer note', async () => {
            await post();

            const emails = sentEmails();
            expect(emails).toHaveLength(1);
            expect(emails[0].HtmlBody).toContain('Whitney');
            expect(emails[0].HtmlBody).toContain("weren't emailed");
            expect(emails[0].HtmlBody).toContain('href="https://test.netlify.app/dashboard/organized"');
            expect(emails[0].HtmlBody).not.toContain('only copy of your results');
        });

        it('does not duplicate or take over an exchange saved twice', async () => {
            await post();
            const response = await post(saveBody, otherUser._id);

            expect(response.statusCode).toBe(200);
            expect(await db.collection('resultsExchanges').countDocuments()).toBe(1);
            expect((await savedDoc()).organizer.equals(alex._id)).toBe(true);
        });

        it('rejects a non-UUID exchangeId', async () => {
            const response = await post({...saveBody, exchangeId: 'nope'});
            expect(response.statusCode).toBe(400);
        });

        it('still only emails, without saving, when no exchangeId is sent', async () => {
            await post({assignments});

            expect(await db.collection('resultsExchanges').countDocuments()).toBe(0);
            expect(sentEmails()[0].HtmlBody).toContain('only copy of your results');
        });
    });

    it('returns 400 when assignments array exceeds 50 items', async () => {
        const assignments = Array.from({length: 51}, (_, i) => ({giver: `Giver${i}`, recipient: `Recipient${i}`}));
        const event = buildEvent('POST', {
            body: {assignments},
            headers: {cookie: await authCookie(alex._id)},
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns 400 when assignments array is empty', async () => {
        const event = buildEvent('POST', {
            body: {assignments: []},
            headers: {cookie: await authCookie(alex._id)},
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns 400 when assignment has empty giver or recipient', async () => {
        const event = buildEvent('POST', {
            body: {assignments: [{giver: '', recipient: 'Alex'}]},
            headers: {cookie: await authCookie(alex._id)},
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns success response body', async () => {
        mockFetch.mockResolvedValueOnce({ok: true, json: () => Promise.resolve([])});
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);

        const responseBody = JSON.parse(response.body);
        expect(responseBody.success).toBe(true);
    });
});
