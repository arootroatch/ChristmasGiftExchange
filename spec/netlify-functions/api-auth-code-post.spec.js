import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {setupMongo, teardownMongo, cleanCollections} from '../shared/mongoSetup.js';
import {makeUser, seedUsers} from '../shared/testData.js';
import {buildEvent} from '../shared/specHelper.js';

vi.mock('../../netlify/shared/logger.mjs');
import {logger} from '../../netlify/shared/logger.mjs';

describe('api-auth-code-post', () => {
    let db, handler, mongo, mockFetch;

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

        const module = await import('../../netlify/functions/api-auth-code-post.mjs');
        handler = module.handler;
    });

    beforeEach(() => {
        mockFetch.mockClear();
    });

    afterEach(async () => {
        await cleanCollections(db, 'users', 'authCodes', 'rateLimits');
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

    it('returns 400 for missing email', async () => {
        const event = buildEvent('POST', {body: {}});
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns 400 for invalid email format', async () => {
        const event = buildEvent('POST', {body: {email: 'not-an-email'}});
        const response = await handler(event);
        expect(response.statusCode).toBe(400);
    });

    it('returns {sent: true} for existing user and sends verification email', async () => {
        const user = makeUser({email: 'exists@test.com'});
        await seedUsers(db, user);

        const event = buildEvent('POST', {body: {email: 'exists@test.com'}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        const body = JSON.parse(response.body);
        expect(body.sent).toBe(true);
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('finds an existing user when the email is typed with different case or whitespace', async () => {
        await seedUsers(db, makeUser({email: 'exists@test.com'}));

        const event = buildEvent('POST', {body: {email: ' Exists@Test.COM '}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(await db.collection('authCodes').findOne({email: 'exists@test.com'})).not.toBeNull();
    });

    it('returns {sent: true} for non-existent email but does NOT send email', async () => {
        const event = buildEvent('POST', {body: {email: 'nobody@test.com'}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        const body = JSON.parse(response.body);
        expect(body.sent).toBe(true);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('sends a code to an unknown email when the gate allows creating the user', async () => {
        const event = buildEvent('POST', {body: {email: 'new@test.com', createIfMissing: true}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        expect(JSON.parse(response.body).sent).toBe(true);
        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(await db.collection('authCodes').findOne({email: 'new@test.com'})).not.toBeNull();
    });

    it('sends a code to an existing user when the gate allows creating the user', async () => {
        await seedUsers(db, makeUser({email: 'exists@test.com'}));

        const event = buildEvent('POST', {body: {email: 'exists@test.com', createIfMissing: true}});
        await handler(event);

        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('does not create the user until the code is verified', async () => {
        const event = buildEvent('POST', {body: {email: 'new@test.com', createIfMissing: true}});
        await handler(event);

        expect(await db.collection('users').findOne({email: 'new@test.com'})).toBeNull();
    });

    it('returns 400 when createIfMissing is not a boolean', async () => {
        const event = buildEvent('POST', {body: {email: 'new@test.com', createIfMissing: 'yes'}});
        const response = await handler(event);

        expect(response.statusCode).toBe(400);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    describe('when Postmark refuses the send', () => {
        function mockPostmarkError(errorCode) {
            mockFetch.mockResolvedValueOnce({
                ok: false,
                status: 422,
                text: () => Promise.resolve(JSON.stringify({ErrorCode: errorCode, Message: 'refused'})),
            });
        }
        beforeEach(() => { vi.mocked(logger.error).mockClear(); });
        const event = () => buildEvent('POST', {body: {email: 'typo@test.com', createIfMissing: true}});

        it('asks the user to check an inactive address, without alerting the developer', async () => {
            mockPostmarkError(406);

            const response = await handler(event());

            expect(response.statusCode).toBe(400);
            expect(JSON.parse(response.body).error).toContain('check your email address');
            expect(vi.mocked(logger.error)).not.toHaveBeenCalled();
        });

        it('still alerts the developer about any other failure', async () => {
            mockPostmarkError(300);

            const response = await handler(event());

            expect(response.statusCode).toBe(500);
            expect(vi.mocked(logger.error)).toHaveBeenCalledTimes(1);
        });
    });

    describe('per-email limit', () => {
        async function requestFromNewIp(body, ip) {
            return handler(buildEvent('POST', {body, headers: {'x-forwarded-for': ip}}));
        }

        async function exhaustLimit(body) {
            for (let i = 0; i < 5; i++) {
                expect((await requestFromNewIp(body, `10.0.0.${i}`)).statusCode).toBe(200);
            }
        }

        it('stops sending to one address even when requests come from different IPs', async () => {
            const body = {email: 'target@test.com', createIfMissing: true};
            await exhaustLimit(body);
            mockFetch.mockClear();

            const response = await requestFromNewIp(body, '10.0.0.99');

            expect(response.statusCode).toBe(429);
            expect(mockFetch).not.toHaveBeenCalled();
        });

        it('keeps the last code usable when the limit is hit', async () => {
            const body = {email: 'target@test.com', createIfMissing: true};
            await exhaustLimit(body);
            const before = await db.collection('authCodes').findOne({email: 'target@test.com'});

            await requestFromNewIp(body, '10.0.0.99');

            const after = await db.collection('authCodes').findOne({email: 'target@test.com'});
            expect(after.codeHash).toBe(before.codeHash);
        });

        it('limits unknown emails the same as known ones so a 429 does not reveal accounts', async () => {
            await exhaustLimit({email: 'nobody@test.com'});

            const response = await requestFromNewIp({email: 'nobody@test.com'}, '10.0.0.99');

            expect(response.statusCode).toBe(429);
        });

        it('does not affect other addresses', async () => {
            await exhaustLimit({email: 'target@test.com', createIfMissing: true});

            const response = await requestFromNewIp({email: 'other@test.com', createIfMissing: true}, '10.0.0.99');

            expect(response.statusCode).toBe(200);
        });
    });

    it('logs info when auth code sent to existing user', async () => {
        const user = makeUser({email: 'exists@test.com'});
        await seedUsers(db, user);
        await handler(buildEvent('POST', {body: {email: 'exists@test.com'}}));
        expect(vi.mocked(logger.info)).toHaveBeenCalledWith('Auth code sent', expect.objectContaining({email: 'exists@test.com'}));
    });

    it('logs info when auth code requested for unknown email', async () => {
        await handler(buildEvent('POST', {body: {email: 'nobody@test.com'}}));
        expect(vi.mocked(logger.info)).toHaveBeenCalledWith('Auth code requested - email not found', expect.objectContaining({email: 'nobody@test.com'}));
    });

    it('stores a code in authCodes collection when user exists', async () => {
        const user = makeUser({email: 'exists@test.com'});
        await seedUsers(db, user);

        const event = buildEvent('POST', {body: {email: 'exists@test.com'}});
        await handler(event);

        const codes = await db.collection('authCodes').find({email: 'exists@test.com'}).toArray();
        expect(codes).toHaveLength(1);
        expect(codes[0].codeHash).toBeDefined();
        expect(codes[0].expiresAt).toBeDefined();
        expect(codes[0].createdAt).toBeDefined();
    });
});
