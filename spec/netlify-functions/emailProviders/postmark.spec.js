import {describe, expect, it, vi, beforeAll, beforeEach, afterAll} from 'vitest';
import {defmulti} from '../../../netlify/shared/multimethod.mjs';

describe('postmark email provider', () => {
    let sendNotificationEmail, sendBatchNotificationEmails;

    beforeAll(async () => {
        process.env.POSTMARK_SERVER_TOKEN = 'test-postmark-token';
        vi.stubGlobal('fetch', vi.fn());

        sendNotificationEmail = defmulti(() => 'postmark');
        sendBatchNotificationEmails = defmulti(() => 'postmark');

        vi.doMock('../../../netlify/shared/emailDispatch.mjs', () => ({
            sendNotificationEmail,
            sendBatchNotificationEmails,
        }));

        await import('../../../netlify/shared/emailProviders/postmark.mjs');
    });

    afterAll(() => {
        vi.unstubAllGlobals();
        delete process.env.POSTMARK_SERVER_TOKEN;
    });

    describe('sendNotificationEmail', () => {
        beforeEach(() => {
            fetch.mockReset();
            fetch.mockResolvedValue({ok: true});
        });

        it('sends to Postmark API with correct headers and body', async () => {
            await sendNotificationEmail('secret-santa', 'user@test.com', 'Subject', {
                name: 'Alex', recipient: 'Whitney', wishlistEditUrl: null, wishlistViewUrl: null,
            });

            expect(fetch).toHaveBeenCalledTimes(1);
            const [url, options] = fetch.mock.calls[0];
            expect(url).toBe('https://api.postmarkapp.com/email');
            expect(options.headers['X-Postmark-Server-Token']).toBe('test-postmark-token');
            expect(options.headers['Content-Type']).toBe('application/json');

            const body = JSON.parse(options.body);
            expect(body.From).toBe('alex@gift-exchange-generator.com');
            expect(body.To).toBe('user@test.com');
            expect(body.Subject).toBe('Subject');
            expect(body.HtmlBody).toContain('Alex');
            expect(body.HtmlBody).toContain('Whitney');
        });

        it('throws with Postmark response body on failure', async () => {
            fetch.mockResolvedValueOnce({
                ok: false,
                status: 422,
                text: () => Promise.resolve('{"ErrorCode":300,"Message":"Invalid email"}'),
            });

            await expect(
                sendNotificationEmail('secret-santa', 'bad@test.com', 'Subject', {
                    name: 'A', recipient: 'B', wishlistEditUrl: null, wishlistViewUrl: null,
                })
            ).rejects.toThrow('Email send failed (422)');
        });

        it("exposes Postmark's own message as the reason", async () => {
            fetch.mockResolvedValueOnce({
                ok: false,
                status: 422,
                text: () => Promise.resolve('{"ErrorCode":406,"Message":"Found inactive addresses: ."}'),
            });

            await expect(
                sendNotificationEmail('secret-santa', 'bad@test.com', 'Subject', {name: 'A', recipient: 'B'})
            ).rejects.toMatchObject({reason: 'Found inactive addresses: bad@test.com.', inactiveRecipient: true});
        });

        it('has no reason when the failure is not from Postmark itself', async () => {
            fetch.mockResolvedValueOnce({ok: false, status: 503, text: () => Promise.resolve('<html>')});

            await expect(
                sendNotificationEmail('secret-santa', 'a@test.com', 'Subject', {name: 'A', recipient: 'B'})
            ).rejects.toMatchObject({reason: undefined, inactiveRecipient: false});
        });

        it('throws for unknown template name', async () => {
            await expect(
                sendNotificationEmail('nonexistent', 'a@b.com', 'Subject', {})
            ).rejects.toThrow('Unknown email template: nonexistent');
        });
    });

    describe('sendBatchNotificationEmails', () => {
        beforeEach(() => {
            fetch.mockReset();
        });

        const messages = [
            {
                to: 'alex@test.com', templateName: 'secret-santa',
                subject: 'Your recipient!',
                parameters: {name: 'Alex', recipient: 'Whitney', wishlistEditUrl: null, wishlistViewUrl: null},
            },
            {
                to: 'whitney@test.com', templateName: 'secret-santa',
                subject: 'Your recipient!',
                parameters: {name: 'Whitney', recipient: 'Alex', wishlistEditUrl: null, wishlistViewUrl: null},
            },
        ];

        it('sends single POST to /email/batch with array of messages', async () => {
            fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve([
                    {ErrorCode: 0, To: 'alex@test.com', MessageID: 'abc'},
                    {ErrorCode: 0, To: 'whitney@test.com', MessageID: 'def'},
                ]),
            });

            await sendBatchNotificationEmails(messages);

            expect(fetch).toHaveBeenCalledTimes(1);
            const [url, options] = fetch.mock.calls[0];
            expect(url).toBe('https://api.postmarkapp.com/email/batch');
            expect(options.headers['X-Postmark-Server-Token']).toBe('test-postmark-token');

            const body = JSON.parse(options.body);
            expect(body).toHaveLength(2);
            expect(body[0].From).toBe('alex@gift-exchange-generator.com');
            expect(body[0].To).toBe('alex@test.com');
            expect(body[0].HtmlBody).toContain('Alex');
            expect(body[1].To).toBe('whitney@test.com');
        });

        it('returns empty emailsFailed when all succeed', async () => {
            fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve([
                    {ErrorCode: 0, To: 'alex@test.com'},
                    {ErrorCode: 0, To: 'whitney@test.com'},
                ]),
            });

            const result = await sendBatchNotificationEmails(messages);
            expect(result.emailsFailed).toEqual([]);
        });

        // Postmark omits To on failed batch entries; results are in the same order as the request.
        function mockBatchWithFailedSecondMessage() {
            fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve([
                    {ErrorCode: 0, To: 'alex@test.com', MessageID: 'abc'},
                    {ErrorCode: 406, Message: 'You tried to send to recipient(s) that have been marked as inactive.'},
                ]),
            });
        }

        it('returns failed emails by request position when Postmark omits To', async () => {
            mockBatchWithFailedSecondMessage();
            const result = await sendBatchNotificationEmails(messages);
            expect(result.emailsFailed).toEqual(['whitney@test.com']);
        });

        it('returns the Postmark error code and message for each failure', async () => {
            mockBatchWithFailedSecondMessage();
            const result = await sendBatchNotificationEmails(messages);
            expect(result.failures).toEqual([{
                email: 'whitney@test.com',
                errorCode: 406,
                message: 'You tried to send to recipient(s) that have been marked as inactive.',
            }]);
        });

        it('lists only inactive recipients as undeliverable', async () => {
            fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve([
                    {ErrorCode: 429, Message: 'Rate limit exceeded'},
                    {ErrorCode: 406, Message: 'Inactive recipient'},
                ]),
            });
            const result = await sendBatchNotificationEmails(messages);
            expect(result.emailsFailed).toEqual(['alex@test.com', 'whitney@test.com']);
            expect(result.undeliverableEmails).toEqual(['whitney@test.com']);
        });

        it('fills in the address when Postmark leaves it blank in the message', async () => {
            fetch.mockResolvedValueOnce({
                ok: true,
                json: () => Promise.resolve([
                    {ErrorCode: 0, To: 'alex@test.com', MessageID: 'abc'},
                    {ErrorCode: 406, Message: 'Found inactive addresses: . Inactive recipients are ones that have generated a hard bounce.'},
                ]),
            });
            const result = await sendBatchNotificationEmails(messages);
            expect(result.failures[0].message)
                .toBe('Found inactive addresses: whitney@test.com. Inactive recipients are ones that have generated a hard bounce.');
        });

        it('throws when Postmark returns non-OK HTTP response', async () => {
            fetch.mockResolvedValueOnce({
                ok: false,
                status: 500,
                text: () => Promise.resolve('Internal Server Error'),
            });

            await expect(sendBatchNotificationEmails(messages))
                .rejects.toThrow('Batch email send failed (500)');
        });
    });
});

describe('sendBatchEmails', () => {
    let sendBatchEmails;

    beforeAll(async () => {
        process.env.CONTEXT = 'production';
        process.env.URL = 'https://test.netlify.app';
        process.env.POSTMARK_SERVER_TOKEN = 'test-postmark-token';
        vi.stubGlobal('fetch', vi.fn());
        vi.resetModules();
        const module = await import('../../../netlify/shared/giverNotification.mjs');
        sendBatchEmails = module.sendBatchEmails;
    });

    beforeEach(() => {
        fetch.mockReset();
    });

    afterAll(() => {
        vi.unstubAllGlobals();
        delete process.env.CONTEXT;
        delete process.env.URL;
        delete process.env.POSTMARK_SERVER_TOKEN;
    });

    const participants = [
        {name: 'Alex', email: 'alex@test.com'},
        {name: 'Whitney', email: 'whitney@test.com'},
    ];
    const assignments = [{giver: 'Alex', recipient: 'Whitney'}, {giver: 'Whitney', recipient: 'Alex'}];
    const userByEmail = {
        'alex@test.com': {},
        'whitney@test.com': {},
    };

    function mockBatchSuccess(emails) {
        fetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve(emails.map(e => ({ErrorCode: 0, To: e}))),
        });
    }

    it('sends single POST to /email/batch', async () => {
        mockBatchSuccess(['alex@test.com', 'whitney@test.com']);
        await sendBatchEmails(participants, assignments, userByEmail, 'exchange-123');

        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0][0]).toBe('https://api.postmarkapp.com/email/batch');
    });

    it('returns empty emailsFailed when all succeed', async () => {
        mockBatchSuccess(['alex@test.com', 'whitney@test.com']);
        const result = await sendBatchEmails(participants, assignments, userByEmail, 'exchange-123');
        expect(result.emailsFailed).toEqual([]);
    });

    it('returns failed emails from Postmark per-message status', async () => {
        fetch.mockResolvedValueOnce({
            ok: true,
            json: () => Promise.resolve([
                {ErrorCode: 0, To: 'alex@test.com'},
                {ErrorCode: 406, To: 'whitney@test.com', Message: 'Inactive'},
            ]),
        });

        const result = await sendBatchEmails(participants, assignments, userByEmail, 'exchange-123');
        expect(result.emailsFailed).toEqual(['whitney@test.com']);
    });

    it('sends correct email content with wishlist URLs', async () => {
        mockBatchSuccess(['alex@test.com', 'whitney@test.com']);
        await sendBatchEmails(participants, assignments, userByEmail, 'exchange-123');

        const body = JSON.parse(fetch.mock.calls[0][1].body);
        expect(body).toHaveLength(2);

        const alexMsg = body.find(m => m.To === 'alex@test.com');
        expect(alexMsg.HtmlBody).toContain('Alex');
        expect(alexMsg.HtmlBody).toContain('Whitney');
    });
});
