import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {setupMongo, teardownMongo, cleanCollections} from '../shared/mongoSetup.js';
import {makeUser, makeExchange, makeLinkExchange, makeResultsExchange, alex, whitney, hunter, seedUsers} from '../shared/testData.js';
import {lookupExchanges, exchangeLines} from '../../dev/exchangeLookup.mjs';

describe('exchangeLookup', () => {
    let db, mongo;
    const olivia = makeUser({name: 'Olivia', email: 'olivia@test.com'});
    const older = makeExchange({
        exchangeId: 'older', organizer: olivia._id, createdAt: new Date('2025-12-01'),
        participants: [alex._id, whitney._id],
        assignments: [{giverId: alex._id, recipientId: whitney._id}, {giverId: whitney._id, recipientId: alex._id}],
    });
    const newer = makeExchange({exchangeId: 'newer', organizer: alex._id, createdAt: new Date('2026-12-01'), participants: [alex._id, hunter._id]});
    const link = makeLinkExchange({
        exchangeId: 'link', organizer: olivia._id, createdAt: new Date('2026-12-05'),
        participants: [{name: 'Ann', recipient: 'Bob', hasDrawn: true}, {name: 'Bob', recipient: 'Ann', hasDrawn: false}],
    });
    const results = makeResultsExchange({
        exchangeId: 'results', organizer: olivia._id, createdAt: new Date('2026-12-03'),
        assignments: [{giver: 'Cat', recipient: 'Dan'}],
    });

    beforeAll(async () => {
        mongo = await setupMongo();
        ({db} = mongo);
    });

    beforeEach(async () => {
        await seedUsers(db, alex, whitney, hunter, olivia);
        await db.collection('exchanges').insertMany([older, newer]);
        await db.collection('linkExchanges').insertOne(link);
        await db.collection('resultsExchanges').insertOne(results);
    });

    afterEach(() => cleanCollections(db, 'users', 'exchanges', 'linkExchanges', 'resultsExchanges'));
    afterAll(() => teardownMongo(mongo));

    const lookupIds = async (input, options) => (await lookupExchanges(db, input, options))
        .map(({user, exchanges}) => [user?.name, exchanges.map(e => e.exchangeId)]);

    it.each(['older', 'link', 'results'])('finds the "%s" exchange by its ID', async (id) => {
        expect(await lookupIds(id)).toEqual([[undefined, [id]]]);
    });

    it('finds exchanges by participant email, newest first, ignoring case', async () => {
        expect(await lookupIds(' Alex@Test.com ')).toEqual([['Alex', ['newer', 'older']]]);
    });

    it.each(['olivia@test.com', 'olivia'])('finds every kind of exchange organized by "%s"', async (input) => {
        expect(await lookupIds(input)).toEqual([['Olivia', ['link', 'results', 'older']]]);
    });

    it('still accepts a query object', async () => {
        expect(await lookupIds({name: 'Whitney'})).toEqual([['Whitney', ['older']]]);
    });

    it('returns every user who shares the name', async () => {
        await seedUsers(db, makeUser({name: 'Hunter', email: 'other-hunter@test.com'}));
        expect(await lookupIds('Hunter')).toEqual([['Hunter', ['newer']], ['Hunter', []]]);
    });

    it('can return only the latest exchange', async () => {
        expect(await lookupIds('Alex', {latestOnly: true})).toEqual([['Alex', ['newer']]]);
    });

    it('can return only organized exchanges', async () => {
        expect(await lookupIds('Alex', {organizedOnly: true})).toEqual([['Alex', ['newer']]]);
    });

    it('returns nothing when no exchange or user matches', async () => {
        expect(await lookupIds('nobody')).toEqual([]);
    });

    it('describes an exchange with emails', async () => {
        const text = (await exchangeLines(db, older)).join('\n');
        expect(text).toContain('Organizer: Olivia <olivia@test.com>');
        expect(text).toContain('Alex <alex@test.com>  →  Whitney <whitney@test.com>');
    });

    it.each([[link, 'Ann  →  Bob'], [results, 'Cat  →  Dan']])('describes an exchange of names only', async (exchange, assignment) => {
        const text = (await exchangeLines(db, exchange)).join('\n');
        expect(text).toContain('Organizer: Olivia <olivia@test.com>');
        expect(text).toContain(assignment);
    });
});
