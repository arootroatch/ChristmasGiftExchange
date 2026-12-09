import {afterAll, afterEach, beforeAll, describe, expect, it} from 'vitest';
import {render, getData, organizerGuideRows, subject} from '../../../netlify/shared/emails/organizerGuide.mjs';
import {setupMongo, teardownMongo, cleanCollections} from '../../shared/mongoSetup.js';
import {makeUser, seedUsers} from '../../shared/testData.js';

const dashboardUrl = 'https://example.com/dashboard/organized';
const drawUrl = 'https://example.com/draw?id=abc-123';

describe('organizerGuide', () => {
    describe('render', () => {
        it('greets the organizer and links to Exchanges You Organized', () => {
            const html = render({name: 'Alex', mode: 'secret-santa', dashboardUrl});

            expect(html).toContain('Hi Alex,');
            expect(html).toContain(`href="${dashboardUrl}"`);
            expect(html).toContain('Exchanges You Organized');
        });

        it.each([
            ['secret-santa', 'your Secret Santa is all set!'],
            ['quick-match', 'your gift exchange is all set!'],
            ['link', 'your Names from a Hat exchange is ready to share!'],
            ['results-only', 'your gift exchange is saved!'],
        ])('%s: uses a heading for that exchange type', (mode, heading) => {
            expect(render({name: 'Alex', mode, dashboardUrl, drawUrl})).toContain(heading);
        });

        it.each([
            ['secret-santa', "Thanks for organizing a Secret Santa for your group of 8!"],
            ['quick-match', "Thanks for organizing a gift exchange for your group of 8!"],
            ['link', "Thanks for organizing a Names from a Hat draw for your group of 8!"],
            ['results-only', "Thanks for organizing a gift exchange for your group of 8!"],
        ])('%s: thanks them personally, naming their group size', (mode, thanks) => {
            expect(render({name: 'Alex', mode, participantCount: 8, dashboardUrl, drawUrl})).toContain(thanks);
        });

        it('invites them to reply to me if anything goes wrong', () => {
            const html = render({name: 'Alex', mode: 'secret-santa', participantCount: 8, dashboardUrl});
            expect(html).toContain("If anything goes sideways, just reply to this email. I'm happy to help.");
        });

        it('escapes the organizer name', () => {
            expect(render({name: '<b>A</b>', mode: 'secret-santa', dashboardUrl})).not.toContain('<b>A</b>');
        });

        it('includes shared layout footer', () => {
            expect(render({name: 'Alex', mode: 'secret-santa', dashboardUrl})).toContain('Happy gift giving!');
        });
    });

    describe('organizerGuideRows', () => {
        const text = (mode, extra = {}) => organizerGuideRows({mode, dashboardUrl, ...extra});

        it.each(['secret-santa', 'quick-match', 'link', 'results-only'])('%s: mentions reusing it next year', (mode) => {
            expect(text(mode, {drawUrl})).toContain('Reuse Exchange');
        });

        it.each(['secret-santa', 'quick-match', 'link', 'results-only'])('%s: points to Exchanges You Organized', (mode) => {
            expect(text(mode, {drawUrl})).toContain('Exchanges You Organized');
        });

        it.each(['secret-santa', 'quick-match', 'link', 'results-only'])('%s: reads as a note, not a tutorial with section headings', (mode) => {
            const html = text(mode, {drawUrl});
            expect(html).not.toContain('<strong');
            expect(html).not.toContain("Here's what you can do");
        });

        it.each(['secret-santa', 'link'])('%s: explains that recipients stay blurred until revealed', (mode) => {
            expect(text(mode, {drawUrl})).toContain('blurred until you click Reveal');
        });

        it.each(['quick-match', 'results-only'])('%s: does not mention blurring', (mode) => {
            expect(text(mode)).not.toContain('blurred');
        });

        it.each(['secret-santa', 'quick-match'])('%s: explains participants can look up a lost email themselves', (mode) => {
            expect(text(mode)).toContain('one-time code');
        });

        it.each(['link', 'results-only'])('%s: does not mention participant emails', (mode) => {
            expect(text(mode, {drawUrl})).not.toContain('one-time code');
        });

        it('secret-santa: mentions wishlists and shipping details', () => {
            expect(text('secret-santa')).toContain('wishlists');
        });

        it.each(['quick-match', 'link', 'results-only'])('%s: does not mention wishlists', (mode) => {
            expect(text(mode, {drawUrl})).not.toContain('wishlist');
        });

        it('link: includes the share link and explains who has drawn', () => {
            const html = text('link', {drawUrl});

            expect(html).toContain(`href="${drawUrl}"`);
            expect(html).toContain("hasn't drawn yet");
            expect(html).toContain('copy it again');
        });

        it.each(['secret-santa', 'quick-match', 'results-only'])('%s: never mentions a share link', (mode) => {
            const html = text(mode);
            expect(html).not.toContain('/draw');
            expect(html).not.toContain("hasn't drawn");
        });

        it('results-only: explains participants were not emailed', () => {
            expect(text('results-only')).toContain("weren't emailed");
        });
    });

    describe('subject', () => {
        it.each([
            ['secret-santa', 'Your Secret Santa is all set'],
            ['quick-match', 'Your gift exchange is all set'],
            ['link', 'Your Names from a Hat link is ready to share'],
            ['results-only', 'Your gift exchange is saved'],
        ])('%s: %s', (mode, expected) => {
            expect(subject(mode)).toBe(expected);
        });
    });

    describe('getData', () => {
        let mongo, db;

        beforeAll(async () => {
            mongo = await setupMongo();
            db = mongo.db;
        });

        afterEach(async () => {
            await cleanCollections(db, 'users');
        });

        afterAll(async () => {
            await teardownMongo(mongo);
        });

        it('returns a sample link-mode guide for the first user', async () => {
            await seedUsers(db, makeUser({name: 'Alex', email: 'a@test.com'}));

            const data = await getData(db);

            expect(data.name).toBe('Alex');
            expect(data.mode).toBe('link');
            expect(data.drawUrl).toContain('/draw?id=');
            expect(data.dashboardUrl).toContain('/dashboard/organized');
        });
    });
});
