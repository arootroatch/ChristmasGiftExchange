import {afterAll, afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import {setupMongo, teardownMongo, cleanCollections} from '../shared/mongoSetup.js';
import {makeUser, seedUsers} from '../shared/testData.js';
import {authCookie, viewAsCookie, buildEvent} from '../shared/specHelper.js';

vi.mock('../../netlify/shared/logger.mjs');
import {logger} from '../../netlify/shared/logger.mjs';

describe('api-exchange-post', () => {
    let db, handler;
    let mongo;
    let mockFetch;

    const postPath = '/.netlify/functions/api-exchange-post';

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
        const module = await import('../../netlify/functions/api-exchange-post.mjs');
        handler = module.handler;
    });

    afterEach(async () => {
        await cleanCollections(db, 'users', 'exchanges');
        mockFetch.mockClear();
    });

    afterAll(async () => {
        vi.unstubAllGlobals();
        delete process.env.URL;
        delete process.env.POSTMARK_SERVER_TOKEN;
        delete process.env.CONTEXT;
        delete process.env.JWT_SECRET;
        await teardownMongo(mongo);
    });

    async function insertOrganizer() {
        const organizer = makeUser({name: 'Organizer', email: 'organizer@test.com'});
        await seedUsers(db, organizer);
        return organizer._id;
    }

    const exchangePayload = {
        exchangeId: 'test-exchange-123',
        isSecretSanta: true,
        houses: [
            {id: 'house1', name: 'Group 1', members: ['Alex', 'Whitney']},
        ],
        participants: [
            {name: 'Alex', email: 'alex@test.com'},
            {name: 'Whitney', email: 'whitney@test.com'},
            {name: 'Hunter', email: 'hunter@test.com'},
        ],
        assignments: [
            {giver: 'Alex', recipient: 'Whitney'},
            {giver: 'Whitney', recipient: 'Hunter'},
            {giver: 'Hunter', recipient: 'Alex'},
        ],
    };

    it('returns 405 for non-POST requests', async () => {
        const event = buildEvent('GET', {path: postPath});
        const response = await handler(event);
        expect(response.statusCode).toBe(405);
    });

    it('returns 401 for request without session cookie', async () => {
        const event = buildEvent('POST', {body: exchangePayload, path: postPath});
        const response = await handler(event);
        expect(response.statusCode).toBe(401);
    });

    it('returns 403 and creates no exchange while admin is viewing as a user', async () => {
        process.env.ADMIN_EMAIL = 'admin@test.com';
        try {
            const admin = makeUser({name: 'Admin', email: 'admin@test.com'});
            const target = makeUser({name: 'Target', email: 'target@test.com'});
            await seedUsers(db, admin, target);
            const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie: await viewAsCookie(admin._id, target._id)}});
            const response = await handler(event);

            expect(response.statusCode).toBe(403);
            expect(JSON.parse(response.body).error).toBe('View-only mode');
            expect(await db.collection('exchanges').countDocuments()).toBe(0);
        } finally {
            delete process.env.ADMIN_EMAIL;
        }
    });

    it('upserts users by email and creates exchange document', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);

        const body = JSON.parse(response.body);
        expect(body.exchangeId).toBe('test-exchange-123');
        expect(body.participants).toHaveLength(3);

        // Verify users were created
        const users = await db.collection('users').find({}).toArray();
        // 3 participants + 1 organizer (may overlap if organizer email matches)
        expect(users.length).toBeGreaterThanOrEqual(3);
        expect(users.find(u => u.email === 'alex@test.com').name).toBe('Alex');
    });

    it('does not return tokens in response', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        const response = await handler(event);
        const body = JSON.parse(response.body);

        body.participants.forEach(p => {
            expect(p.token).toBeUndefined();
        });
    });

    it('preserves existing user data on upsert', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        await seedUsers(db, makeUser({
            email: 'alex@test.com',
            name: 'Alex',
            wishlists: [{url: 'https://amazon.com/wishlist', title: 'My List'}],
        }));

        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        await handler(event);

        // Verify wishlists were preserved in DB
        const user = await db.collection('users').findOne({email: 'alex@test.com'});
        expect(user.wishlists).toHaveLength(1);
        expect(user.wishlists[0].url).toBe('https://amazon.com/wishlist');
    });

    it('matches existing users regardless of email case and whitespace', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const existing = makeUser({name: 'Alex', email: 'alex@test.com'});
        await seedUsers(db, existing);
        const payload = {
            ...exchangePayload,
            participants: [
                {name: 'Alex', email: ' Alex@Test.com '},
                ...exchangePayload.participants.slice(1),
            ],
        };

        const event = buildEvent('POST', {body: payload, path: postPath, headers: {cookie}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        const alexUsers = await db.collection('users').find({email: /alex@test\.com/i}).toArray();
        expect(alexUsers).toHaveLength(1);
        expect(alexUsers[0].email).toBe('alex@test.com');
        const exchange = await db.collection('exchanges').findOne({exchangeId: payload.exchangeId});
        expect(exchange.participants.map(String)).toContain(existing._id.toString());
    });

    it('creates exchange document with user ObjectIds', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        await handler(event);

        const exchange = await db.collection('exchanges').findOne({exchangeId: 'test-exchange-123'});

        expect(exchange).toBeDefined();
        expect(exchange.isSecretSanta).toBe(true);
        expect(exchange.createdAt).toBeInstanceOf(Date);
        expect(exchange.participants).toHaveLength(3);
        expect(exchange.assignments).toHaveLength(3);
        expect(exchange.houses).toHaveLength(1);
        expect(exchange.houses[0].name).toBe('Group 1');
        expect(exchange.houses[0].members).toHaveLength(2);
    });

    it('stores organizer ObjectId on exchange document', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        await handler(event);

        const exchange = await db.collection('exchanges').findOne({exchangeId: 'test-exchange-123'});

        expect(exchange.organizer.equals(organizerId)).toBe(true);
    });

    it('exchange assignments reference correct user ObjectIds', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        await handler(event);

        const exchange = await db.collection('exchanges').findOne({exchangeId: 'test-exchange-123'});
        const users = await db.collection('users').find({}).toArray();

        const alex = users.find(u => u.email === 'alex@test.com');
        const whitney = users.find(u => u.email === 'whitney@test.com');

        const alexAssignment = exchange.assignments.find(a => a.giverId.equals(alex._id));
        expect(alexAssignment.recipientId.equals(whitney._id)).toBe(true);
    });

    it('returns 400 for invalid participant email', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {
            body: {
                ...exchangePayload,
                participants: [
                    {name: 'Alex', email: 'not-an-email'},
                    {name: 'Whitney', email: 'whitney@test.com'},
                    {name: 'Hunter', email: 'hunter@test.com'},
                ],
            },
            path: postPath,
            headers: {cookie},
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns 400 when assignment giver is not in participants', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {
            body: {
                ...exchangePayload,
                assignments: [
                    {giver: 'Nobody', recipient: 'Whitney'},
                    {giver: 'Whitney', recipient: 'Hunter'},
                    {giver: 'Hunter', recipient: 'Alex'},
                ],
            },
            path: postPath,
            headers: {cookie},
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns 400 when assignment recipient is not in participants', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {
            body: {
                ...exchangePayload,
                assignments: [
                    {giver: 'Alex', recipient: 'Ghost'},
                    {giver: 'Whitney', recipient: 'Hunter'},
                    {giver: 'Hunter', recipient: 'Alex'},
                ],
            },
            path: postPath,
            headers: {cookie},
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns 400 for missing required fields', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {body: {isSecretSanta: true}, path: postPath, headers: {cookie}});
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
        const body = JSON.parse(response.body);
        expect(body.error).toContain('Missing required field');
    });

    it('returns 400 when participants have duplicate emails', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {
            body: {
                ...exchangePayload,
                participants: [
                    {name: 'Alex', email: 'same@test.com'},
                    {name: 'Whitney', email: 'same@test.com'},
                    {name: 'Hunter', email: 'hunter@test.com'},
                ],
            },
            path: postPath,
            headers: {cookie},
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
        const body = JSON.parse(response.body);
        expect(body.error).toContain('unique');
    });

    it('returns 400 when participant emails differ only by case', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {
            body: {
                ...exchangePayload,
                participants: [
                    {name: 'Alex', email: 'Same@Test.com'},
                    {name: 'Whitney', email: 'same@test.com'},
                    {name: 'Hunter', email: 'hunter@test.com'},
                ],
            },
            path: postPath,
            headers: {cookie},
        });
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns emailsFailed as empty array when all emails succeed', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        const response = await handler(event);
        const body = JSON.parse(response.body);

        expect(body.emailsFailed).toEqual([]);
    });

    describe('when Postmark rejects some giver emails', () => {
        // Real Postmark batch shape: failed entries omit To, results are in request order.
        function mockWhitneyRejected() {
            mockFetch.mockImplementation(async (url) => url === 'https://api.postmarkapp.com/email/batch'
                ? {ok: true, json: async () => [
                    {ErrorCode: 0, To: 'alex@test.com'},
                    {ErrorCode: 406, Message: 'Inactive recipient'},
                    {ErrorCode: 0, To: 'hunter@test.com'},
                ]}
                : {ok: true, json: async () => []});
        }

        async function postWithRejection() {
            mockWhitneyRejected();
            try {
                const cookie = await authCookie(await insertOrganizer());
                return await handler(buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}}));
            } finally {
                mockFetch.mockReset();
                mockFetch.mockResolvedValue({ok: true, json: () => Promise.resolve([])});
            }
        }

        it('returns the rejected addresses in emailsFailed', async () => {
            const response = await postWithRejection();
            expect(JSON.parse(response.body).emailsFailed).toEqual(['whitney@test.com']);
        });

        it('returns undeliverable addresses separately', async () => {
            const response = await postWithRejection();
            expect(JSON.parse(response.body).undeliverableEmails).toEqual(['whitney@test.com']);
        });

        it('warns with the Postmark reason, without raising an error', async () => {
            vi.mocked(logger.error).mockClear();
            await postWithRejection();
            expect(vi.mocked(logger.warn)).toHaveBeenCalledWith('Exchange created: undeliverable addresses', expect.objectContaining({
                exchangeId: 'test-exchange-123',
                emailsFailed: [{email: 'whitney@test.com', errorCode: 406, message: 'Inactive recipient'}],
            }));
            expect(vi.mocked(logger.error)).not.toHaveBeenCalled();
        });
    });

    describe('organizer guide email', () => {
        const guideEmails = () => mockFetch.mock.calls
            .filter(([url]) => url === 'https://api.postmarkapp.com/email')
            .map(([, init]) => JSON.parse(init.body));

        async function postAsOrganizer(payload = exchangePayload) {
            const organizerId = await insertOrganizer();
            const cookie = await authCookie(organizerId);
            return handler(buildEvent('POST', {body: payload, path: postPath, headers: {cookie}}));
        }

        it.each([
            [true, 'Your Secret Santa is all set', 'Thanks for organizing a Secret Santa for your group of 3!'],
            [false, 'Your gift exchange is all set', 'Thanks for organizing a gift exchange for your group of 3!'],
        ])('isSecretSanta %s: sends the organizer a guide tailored to the exchange', async (isSecretSanta, subject, thanks) => {
            await postAsOrganizer({...exchangePayload, isSecretSanta});

            const [email] = guideEmails();
            expect(guideEmails()).toHaveLength(1);
            expect(email.To).toBe('organizer@test.com');
            expect(email.Subject).toBe(subject);
            expect(email.HtmlBody).toContain('Hi Organizer,');
            expect(email.HtmlBody).toContain(thanks);
            expect(email.HtmlBody).toContain('href="https://test.netlify.app/dashboard/organized"');
        });

        it('still succeeds and logs when the guide email fails', async () => {
            mockFetch.mockImplementation(async (url) => url === 'https://api.postmarkapp.com/email'
                ? {ok: false, status: 500, text: async () => 'boom'}
                : {ok: true, json: async () => []});
            try {
                const response = await postAsOrganizer();

                expect(response.statusCode).toBe(200);
                expect(await db.collection('exchanges').countDocuments()).toBe(1);
                expect(vi.mocked(logger.error)).toHaveBeenCalledWith('Organizer guide email failed', expect.objectContaining({exchangeId: 'test-exchange-123'}));
            } finally {
                mockFetch.mockReset();
                mockFetch.mockResolvedValue({ok: true, json: () => Promise.resolve([])});
            }
        });
    });

    it('logs info when exchange is created', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        await handler(event);
        expect(vi.mocked(logger.info)).toHaveBeenCalledWith('Exchange created', expect.objectContaining({participantCount: 3}));
    });

    it('updates user name on upsert if different', async () => {
        const organizerId = await insertOrganizer();
        const cookie = await authCookie(organizerId);
        await seedUsers(db, makeUser({
            email: 'alex@test.com',
            name: 'Old Name',
        }));

        const event = buildEvent('POST', {body: exchangePayload, path: postPath, headers: {cookie}});
        await handler(event);

        const user = await db.collection('users').findOne({email: 'alex@test.com'});
        expect(user.name).toBe('Alex');
    });
});
