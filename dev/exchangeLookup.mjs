const EXCHANGE_COLLECTIONS = ["exchanges", "linkExchanges", "resultsExchanges"];
const CASE_INSENSITIVE = {locale: "en", strength: 2};

async function findInAll(db, query) {
    const found = await Promise.all(EXCHANGE_COLLECTIONS.map(name => db.collection(name).find(query).toArray()));
    return found.flat().sort((a, b) => b.createdAt - a.createdAt);
}

async function findUsers(db, input) {
    const query = typeof input === "string" ? {$or: [{email: input}, {name: input}]} : input;
    return db.collection("users").find(query).collation(CASE_INSENSITIVE).toArray();
}

// input: an exchange ID, an email, a name, or a user query object.
// Returns [{user, exchanges}], newest exchange first; user is absent when matched by exchange ID.
export async function lookupExchanges(db, input, {latestOnly = false, organizedOnly = false} = {}) {
    const term = typeof input === "string" ? input.trim() : input;
    if (typeof term === "string") {
        const exchanges = await findInAll(db, {exchangeId: term});
        if (exchanges.length > 0) return [{exchanges}];
    }

    const users = await findUsers(db, term);
    return Promise.all(users.map(async (user) => {
        const query = organizedOnly
            ? {organizer: user._id}
            : {$or: [{participants: user._id}, {organizer: user._id}]};
        const exchanges = await findInAll(db, query);
        return {user, exchanges: latestOnly ? exchanges.slice(0, 1) : exchanges};
    }));
}

// Link exchanges keep each recipient on the participant; the others have an assignments list.
function assignmentPairs(ex) {
    if (ex.assignments) return ex.assignments.map(a => [a.giverId ?? a.giver, a.recipientId ?? a.recipient]);
    return ex.participants.map(p => [p.name, p.recipient]);
}

// Participants are user IDs in regular exchanges, and plain names in link and results exchanges.
export async function exchangeLines(db, ex) {
    const ids = [...ex.participants, ex.organizer].filter(p => p?._bsontype === "ObjectId");
    const people = await db.collection("users").find({_id: {$in: ids}}).toArray();
    const nameOf = (person) => {
        const user = people.find(p => p._id.equals(person));
        return user ? `${user.name} <${user.email}>` : String(person);
    };

    return [
        `\n  Exchange: ${ex.exchangeId}`,
        `    Created: ${ex.createdAt.toISOString()}  Secret Santa: ${ex.isSecretSanta ?? "n/a"}`,
        ...(ex.organizer ? [`    Organizer: ${nameOf(ex.organizer)}`] : []),
        ...ex.houses.map(h => `    House "${h.name}": ${h.members.map(nameOf).join(", ")}`),
        "    Assignments:",
        ...assignmentPairs(ex).map(([giver, recipient]) => `      ${nameOf(giver)}  →  ${nameOf(recipient)}`),
    ];
}
