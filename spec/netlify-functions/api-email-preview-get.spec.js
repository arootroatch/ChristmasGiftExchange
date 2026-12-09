import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import {setupMongo, teardownMongo, cleanCollections} from '../shared/mongoSetup.js';
import {makeUser, makeExchange, seedUsers, seedExchange} from '../shared/testData.js';

describe('api-email-preview-get', () => {
    let handler, mongo, db;
    const originalContext = process.env.CONTEXT;

    beforeAll(async () => {
        process.env.CONTEXT = 'dev';
        mongo = await setupMongo();
        db = mongo.db;
        const module = await import('../../netlify/functions/api-email-preview-get.mjs');
        handler = module.handler;
    });

    afterEach(async () => {
        await cleanCollections(db, 'users', 'exchanges');
    });

    afterAll(async () => {
        process.env.CONTEXT = originalContext;
        await teardownMongo(mongo);
    });

    it('returns 404 when CONTEXT is not dev', async () => {
        const savedContext = process.env.CONTEXT;
        process.env.CONTEXT = 'production';

        const response = await handler({httpMethod: 'GET', queryStringParameters: {}});
        expect(response.statusCode).toBe(404);

        process.env.CONTEXT = savedContext;
    });

    it('returns 405 for non-GET requests', async () => {
        const response = await handler({httpMethod: 'POST', queryStringParameters: {}});
        expect(response.statusCode).toBe(405);
    });

    it('returns template names when no template query param', async () => {
        const response = await handler({httpMethod: 'GET', queryStringParameters: {}});
        expect(response.statusCode).toBe(200);

        const body = JSON.parse(response.body);
        const templates = body.map(entry => entry.template);
        expect(templates).toContain('secretSanta');
        expect(templates).toContain('resultsSummary');
        expect(templates).toContain('wishlistNotification');
        expect(templates).toContain('contactInfo');
        expect(templates).toContain('errorAlert');
        expect(templates).toContain('verificationCode');
        expect(templates).toContain('organizerGuide');
        expect(templates).not.toContain('layout');
        expect(templates).not.toContain('escapeHtml');
        expect(templates).not.toContain('wishlistLink');
    });

    it('returns rendered HTML for a valid template', async () => {
        const alex = makeUser({name: 'Alex', email: 'a@test.com'});
        const hunter = makeUser({name: 'Hunter', email: 'h@test.com'});

        await seedUsers(db, alex, hunter);
        await seedExchange(db, makeExchange({
            isSecretSanta: true,
            participants: [alex._id, hunter._id],
            assignments: [{giverId: alex._id, recipientId: hunter._id}],
        }));

        const response = await handler({
            httpMethod: 'GET',
            queryStringParameters: {template: 'secretSanta'},
        });

        expect(response.statusCode).toBe(200);
        expect(response.headers['Content-Type']).toBe('text/html');
        expect(response.body).toContain('Greetings, Alex!');
        expect(response.body).toContain('Hunter!');
    });

    it('lists a separate entry for each organizer guide version', async () => {
        const response = await handler({httpMethod: 'GET', queryStringParameters: {}});
        const body = JSON.parse(response.body);

        expect(body).toContainEqual({template: 'organizerGuide', variant: 'secret-santa', label: 'Organizer Guide: Secret Santa'});
        expect(body).toContainEqual({template: 'organizerGuide', variant: 'quick-match', label: 'Organizer Guide: Quick Match'});
        expect(body).toContainEqual({template: 'organizerGuide', variant: 'link', label: 'Organizer Guide: Names from a Hat'});
        expect(body).toContainEqual({template: 'resultsSummary', variant: 'saved', label: 'Results Summary: Saved (Organizer Note)'});
        expect(body).toContainEqual({template: 'resultsSummary', variant: 'unsaved', label: 'Results Summary: Not Saved'});
        expect(body).toContainEqual({template: 'secretSanta', label: 'Secret Santa'});
    });

    it.each([
        ['secret-santa', 'Thanks for organizing a Secret Santa'],
        ['quick-match', 'Thanks for organizing a gift exchange'],
        ['link', 'Thanks for organizing a Names from a Hat draw'],
    ])('renders the %s organizer guide', async (variant, text) => {
        await seedUsers(db, makeUser({name: 'Alex', email: 'a@test.com'}));

        const response = await handler({
            httpMethod: 'GET',
            queryStringParameters: {template: 'organizerGuide', variant},
        });

        expect(response.statusCode).toBe(200);
        expect(response.body).toContain(text);
    });

    it.each([
        ['saved', "weren't emailed", 'only copy of your results'],
        ['unsaved', 'only copy of your results', "weren't emailed"],
    ])('renders the %s results summary', async (variant, present, absent) => {
        const alex = makeUser({name: 'Alex', email: 'a@test.com'});
        const hunter = makeUser({name: 'Hunter', email: 'h@test.com'});
        await seedUsers(db, alex, hunter);
        await seedExchange(db, makeExchange({
            participants: [alex._id, hunter._id],
            assignments: [{giverId: alex._id, recipientId: hunter._id}, {giverId: hunter._id, recipientId: alex._id}],
        }));

        const response = await handler({
            httpMethod: 'GET',
            queryStringParameters: {template: 'resultsSummary', variant},
        });

        expect(response.body).toContain(present);
        expect(response.body).not.toContain(absent);
    });

    it('returns 400 for unknown variant', async () => {
        const response = await handler({
            httpMethod: 'GET',
            queryStringParameters: {template: 'organizerGuide', variant: 'nope'},
        });
        expect(response.statusCode).toBe(400);
    });

    it('returns 400 for unknown template name', async () => {
        const response = await handler({
            httpMethod: 'GET',
            queryStringParameters: {template: 'nonexistent'},
        });
        expect(response.statusCode).toBe(400);
    });
});
