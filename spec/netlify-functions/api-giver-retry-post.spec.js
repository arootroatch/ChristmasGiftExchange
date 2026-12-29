import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {setupMongo, teardownMongo, cleanCollections} from '../shared/mongoSetup.js';
import {makeUser, alex, whitney, hunter, makeExchange, makeLinkExchange, makeResultsExchange, threePersonExchange, seedUsers, seedExchange, findUser, findExchange} from '../shared/testData.js';
import {authCookie, buildEvent} from '../shared/specHelper.js';

vi.mock('../../netlify/shared/logger.mjs');
import {logger} from '../../netlify/shared/logger.mjs';

describe('api-giver-retry-post', () => {
    let db, handler, mongo, mockFetch;

    let otherUser;
    let exchange;

    beforeAll(async () => {
        mongo = await setupMongo();
        ({db} = mongo);

        process.env.JWT_SECRET = 'test-secret';
        process.env.URL = 'https://test.netlify.app';
        process.env.POSTMARK_SERVER_TOKEN = 'test-postmark-token';
        process.env.CONTEXT = 'production';

        mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve([]),
        });
        vi.stubGlobal('fetch', mockFetch);

        const module = await import('../../netlify/functions/api-giver-retry-post.mjs');
        handler = module.handler;
    });

    beforeEach(async () => {
        mockFetch.mockClear();

        otherUser = makeUser({name: 'Stranger', email: 'stranger@test.com'});

        await seedUsers(db, alex, otherUser, whitney, hunter);

        exchange = threePersonExchange;
        await seedExchange(db, exchange);
    });

    afterEach(async () => {
        await cleanCollections(db, 'users', 'exchanges', 'linkExchanges', 'resultsExchanges', 'rateLimits');
    });

    afterAll(async () => {
        vi.unstubAllGlobals();
        delete process.env.JWT_SECRET;
        delete process.env.URL;
        delete process.env.POSTMARK_SERVER_TOKEN;
        delete process.env.CONTEXT;
        await teardownMongo(mongo);
    });

    function mockBatchResponse(emails, failedEmails = []) {
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve(
                // Real Postmark shape: failed entries carry no To
                emails.map(e => failedEmails.includes(e)
                    ? {ErrorCode: 406, Message: 'Inactive recipient'}
                    : {ErrorCode: 0, To: e})
            ),
        });
    }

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

    it('returns 401 for invalid cookie', async () => {
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: 'session=invalid'}});
        const response = await handler(event);
        expect(response.statusCode).toBe(401);
    });

    it('returns 403 when authenticated user is not the organizer', async () => {
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(otherUser._id)}});
        const response = await handler(event);
        expect(response.statusCode).toBe(403);
    });

    it('returns 404 for non-existent exchange', async () => {
        const event = buildEvent('POST', {body: {exchangeId: 'non-existent'}, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);
        expect(response.statusCode).toBe(404);
    });

    it('sends batch emails to all participants using DB data', async () => {
        mockBatchResponse(['alex@test.com', 'whitney@test.com', 'hunter@test.com']);
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(mockFetch.mock.calls[0][0]).toBe('https://api.postmarkapp.com/email/batch');

        const body = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(body).toHaveLength(3);

        const alexMsg = body.find(m => m.To === 'alex@test.com');
        expect(alexMsg.HtmlBody).toContain('Whitney');
    });

    it('filters to subset when participantEmails provided', async () => {
        mockBatchResponse(['alex@test.com']);
        const event = buildEvent('POST', {body: {
            exchangeId: exchange.exchangeId,
            participantEmails: ['alex@test.com'],
        }, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        const body = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(body).toHaveLength(1);
        expect(body[0].To).toBe('alex@test.com');
    });

    it('matches participantEmails regardless of case', async () => {
        mockBatchResponse(['alex@test.com']);
        const event = buildEvent('POST', {body: {
            exchangeId: exchange.exchangeId,
            participantEmails: ['Alex@Test.com'],
        }, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);

        expect(response.statusCode).toBe(200);
        const body = JSON.parse(mockFetch.mock.calls[0][1].body);
        expect(body.map(m => m.To)).toEqual(['alex@test.com']);
    });

    it('rejects participantEmails that do not exist in the exchange', async () => {
        const event = buildEvent('POST', {body: {
            exchangeId: exchange.exchangeId,
            participantEmails: ['nobody@test.com'],
        }, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);
        expect(response.statusCode).toBe(400);

        const responseBody = JSON.parse(response.body);
        expect(responseBody.error).toContain('nobody@test.com');
    });

    it('returns sent, total, and emailsFailed', async () => {
        mockBatchResponse(['alex@test.com', 'whitney@test.com', 'hunter@test.com']);
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);
        const responseBody = JSON.parse(response.body);

        expect(responseBody.sent).toBe(3);
        expect(responseBody.total).toBe(3);
        expect(responseBody.emailsFailed).toEqual([]);
    });

    it('counts partial failures and leaves alerting to logger.error', async () => {
        mockBatchResponse(
            ['alex@test.com', 'whitney@test.com', 'hunter@test.com'],
            ['whitney@test.com']
        );

        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(alex._id)}});
        const response = await handler(event);
        const responseBody = JSON.parse(response.body);

        expect(responseBody.sent).toBe(2);
        expect(responseBody.total).toBe(3);
        expect(responseBody.emailsFailed).toEqual(['whitney@test.com']);
        expect(mockFetch).toHaveBeenCalledTimes(1); // the batch only; no direct error-alert
    });

    it('sends email without token-based URLs', async () => {
        mockBatchResponse(['alex@test.com', 'whitney@test.com', 'hunter@test.com']);
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(alex._id)}});
        await handler(event);

        const body = JSON.parse(mockFetch.mock.calls[0][1].body);
        const alexMsg = body.find(m => m.To === 'alex@test.com');
        expect(alexMsg.HtmlBody).not.toContain('wishlist/edit?user=');
    });

    it('logs info when giver retry is initiated', async () => {
        mockBatchResponse(['alex@test.com', 'whitney@test.com', 'hunter@test.com']);
        const event = buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(alex._id)}});
        await handler(event);
        expect(vi.mocked(logger.info)).toHaveBeenCalledWith('Giver retry initiated', expect.objectContaining({exchangeId: exchange.exchangeId}));
    });

    describe('when emails fail', () => {
        const rateLimited = {email: 'alex@test.com', errorCode: 429, message: 'Rate limit exceeded'};
        const inactive = {email: 'whitney@test.com', errorCode: 406, message: 'Inactive recipient'};

        async function retryWithFailures(...failures) {
            vi.mocked(logger.error).mockClear();
            vi.mocked(logger.warn).mockClear();
            const byEmail = new Map(failures.map(f => [f.email, {ErrorCode: f.errorCode, Message: f.message}]));
            mockFetch.mockResolvedValueOnce({
                ok: true,
                json: async () => [alex, whitney, hunter].map(u => byEmail.get(u.email) ?? {ErrorCode: 0, To: u.email}),
            });
            return handler(buildEvent('POST', {body: {exchangeId: exchange.exchangeId}, headers: {cookie: await authCookie(alex._id)}}));
        }

        it('returns undeliverable addresses separately', async () => {
            const response = await retryWithFailures(rateLimited, inactive);
            expect(JSON.parse(response.body)).toEqual({
                sent: 1, total: 3,
                emailsFailed: ['alex@test.com', 'whitney@test.com'],
                undeliverableEmails: ['whitney@test.com'],
            });
        });

        it('warns about undeliverable addresses without raising an error', async () => {
            await retryWithFailures(inactive);
            expect(logger.warn).toHaveBeenCalledWith('Giver retry: undeliverable addresses', expect.objectContaining({
                exchangeId: exchange.exchangeId, emailsFailed: [inactive],
            }));
            expect(logger.error).not.toHaveBeenCalled();
        });

        it('raises an error for only the other failures', async () => {
            await retryWithFailures(rateLimited, inactive);
            expect(logger.error).toHaveBeenCalledWith('Giver retry: email failures', expect.objectContaining({
                exchangeId: exchange.exchangeId, emailsFailed: [rateLimited],
            }));
        });
    });

    describe('when two participants have the same name', () => {
        beforeEach(async () => {
            await db.collection('users').updateOne({_id: hunter._id}, {$set: {name: 'Whitney'}});
        });

        async function postRetry(body = {}) {
            return handler(buildEvent('POST', {
                body: {exchangeId: exchange.exchangeId, ...body},
                headers: {cookie: await authCookie(alex._id)},
            }));
        }

        const sentMessages = () => JSON.parse(mockFetch.mock.calls[0][1].body);

        it('sends each of them their own recipient', async () => {
            mockBatchResponse(['alex@test.com', 'whitney@test.com', 'hunter@test.com']);
            await postRetry();

            expect(sentMessages().map(m => m.To)).toEqual(['alex@test.com', 'whitney@test.com', 'hunter@test.com']);
            expect(sentMessages()[2].HtmlBody).toContain('Alex');
        });

        it('emails only the one that was asked for', async () => {
            mockBatchResponse(['hunter@test.com']);
            await postRetry({participantEmails: ['hunter@test.com']});

            expect(sentMessages().map(m => m.To)).toEqual(['hunter@test.com']);
        });

        it('keeps them as separate users when both addresses are corrected', async () => {
            mockBatchResponse(['whitney@fixed.com', 'hunter@fixed.com']);
            await postRetry({corrections: [
                {from: 'whitney@test.com', to: 'whitney@fixed.com'},
                {from: 'hunter@test.com', to: 'hunter@fixed.com'},
            ]});

            const newWhitney = await findUser(db, {email: 'whitney@fixed.com'});
            const newHunter = await findUser(db, {email: 'hunter@fixed.com'});
            const saved = await findExchange(db, {exchangeId: exchange.exchangeId});
            expect(saved.participants).toEqual([alex._id, newWhitney._id, newHunter._id]);
            expect(saved.assignments).toEqual([
                {giverId: alex._id, recipientId: newWhitney._id},
                {giverId: newWhitney._id, recipientId: newHunter._id},
                {giverId: newHunter._id, recipientId: alex._id},
            ]);
            expect(sentMessages().map(m => m.To)).toEqual(['whitney@fixed.com', 'hunter@fixed.com']);
        });
    });

    describe('corrections', () => {
        async function postRetry(body) {
            return handler(buildEvent('POST', {
                body: {exchangeId: exchange.exchangeId, ...body},
                headers: {cookie: await authCookie(alex._id)},
            }));
        }

        const sentMessages = () => JSON.parse(mockFetch.mock.calls[0][1].body);

        it('emails only the corrected participant, at the new address', async () => {
            mockBatchResponse(['whitney@fixed.com']);
            const response = await postRetry({corrections: [{from: 'whitney@test.com', to: 'whitney@fixed.com'}]});

            expect(response.statusCode).toBe(200);
            expect(sentMessages().map(m => m.To)).toEqual(['whitney@fixed.com']);
            expect(sentMessages()[0].HtmlBody).toContain('Hunter');
        });

        it('links the exchange to a user with the new address', async () => {
            mockBatchResponse(['whitney@fixed.com']);
            await postRetry({corrections: [{from: 'whitney@test.com', to: 'whitney@fixed.com'}]});

            const corrected = await findUser(db, {email: 'whitney@fixed.com'});
            expect(corrected.name).toBe('Whitney');

            const saved = await findExchange(db, {exchangeId: exchange.exchangeId});
            expect(saved.participants).toEqual([alex._id, corrected._id, hunter._id]);
            expect(saved.assignments).toEqual([
                {giverId: alex._id, recipientId: corrected._id},
                {giverId: corrected._id, recipientId: hunter._id},
                {giverId: hunter._id, recipientId: alex._id},
            ]);
            expect(saved.houses[0].members).toEqual([alex._id, corrected._id, hunter._id]);
        });

        it("rejects another participant's address without saving or sending", async () => {
            const response = await postRetry({corrections: [{from: 'whitney@test.com', to: 'Hunter@test.com'}]});

            expect(response.statusCode).toBe(400);
            expect(JSON.parse(response.body).error).toBe('Each participant must have a unique email address');
            expect(await findExchange(db, {exchangeId: exchange.exchangeId})).toEqual(exchange);
            expect(mockFetch).not.toHaveBeenCalled();
        });

        it('can be resubmitted after the correction was already saved', async () => {
            const corrections = [{from: 'whitney@test.com', to: 'whitney@fixed.com'}];
            mockFetch.mockResolvedValueOnce({ok: false, status: 500, text: async () => 'down'});
            expect((await postRetry({corrections})).statusCode).toBe(500);
            mockFetch.mockClear();

            mockBatchResponse(['whitney@fixed.com']);
            expect((await postRetry({corrections})).statusCode).toBe(200);
            expect(sentMessages().map(m => m.To)).toEqual(['whitney@fixed.com']);
        });

        describe('the user with the mistyped address', () => {
            const correctWhitney = async () => {
                mockBatchResponse(['whitney@fixed.com']);
                await postRetry({corrections: [{from: 'whitney@test.com', to: 'whitney@fixed.com'}]});
            };
            const oldUser = () => findUser(db, {_id: whitney._id});

            it('is removed when nothing else uses it', async () => {
                await correctWhitney();
                expect(await oldUser()).toBeNull();
            });

            it.each([
                ['participates in another exchange', 'exchanges', () => makeExchange({participants: [whitney._id]})],
                ['organized another exchange', 'exchanges', () => makeExchange({organizer: whitney._id})],
                ['organized a link exchange', 'linkExchanges', () => makeLinkExchange({organizer: whitney._id})],
                ['organized a results exchange', 'resultsExchanges', () => makeResultsExchange({organizer: whitney._id})],
            ])('is kept when it %s', async (_, collection, makeDoc) => {
                await db.collection(collection).insertOne(makeDoc());
                await correctWhitney();
                expect(await oldUser()).toEqual(whitney);
            });

            it.each([
                ['wishlists', [{url: 'https://example.com/list', title: 'List'}]],
                ['wishItems', [{url: 'https://example.com/item', title: 'Item', price: 0}]],
            ])('is kept when it has %s', async (field, value) => {
                await db.collection('users').updateOne({_id: whitney._id}, {$set: {[field]: value}});
                await correctWhitney();
                expect(await oldUser()).toEqual({...whitney, [field]: value});
            });
        });
    });
});
