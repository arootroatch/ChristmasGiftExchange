import {getUsersCollection, getExchangesCollection, getLinkExchangesCollection, getResultsExchangesCollection} from "./db.mjs";
import {isAdminEmail, normalizeEmail} from "./email.mjs";

const ADMIN_REASON = "The admin account's address can't be changed here.";
const SAME_EXCHANGE_REASON = "Both accounts are in the same exchange, so they can't be merged.";

async function countExchanges(user) {
    const [exchangesCol, linkCol, resultsCol] = await Promise.all([
        getExchangesCollection(), getLinkExchangesCollection(), getResultsExchangesCollection(),
    ]);
    const counts = await Promise.all([
        exchangesCol.countDocuments({$or: [{participants: user._id}, {organizer: user._id}]}),
        linkCol.countDocuments({organizer: user._id}),
        resultsCol.countDocuments({organizer: user._id}),
    ]);
    return counts.reduce((sum, count) => sum + count, 0);
}

async function shareAnExchange(user, other) {
    const exchangesCol = await getExchangesCollection();
    return !!await exchangesCol.findOne({participants: {$all: [user._id, other._id]}});
}

// Read-only: says what changing the user's address would involve.
export async function planEmailCorrection(user, newEmail) {
    const email = normalizeEmail(newEmail);
    const exchangeCount = await countExchanges(user);
    if (email === normalizeEmail(user.email)) return {action: "none", exchangeCount};
    if (isAdminEmail(user.email)) return {action: "refuse", exchangeCount, reason: ADMIN_REASON};

    const usersCol = await getUsersCollection();
    const existingUser = await usersCol.findOne({email});
    if (!existingUser) return {action: "update", exchangeCount};
    if (await shareAnExchange(user, existingUser)) {
        return {action: "refuse", exchangeCount, existingUser, reason: SAME_EXCHANGE_REASON};
    }
    return {action: "merge", exchangeCount, existingUser};
}

// Built in code rather than with array filters, which fail on documents that lack one of the arrays.
function repointedFields({participants, assignments, houses}, fromId, toId) {
    const swap = id => id.equals(fromId) ? toId : id;
    return {
        participants: participants.map(swap),
        ...(assignments && {assignments: assignments.map(a => ({...a, giverId: swap(a.giverId), recipientId: swap(a.recipientId)}))}),
        ...(houses && {houses: houses.map(h => h.members ? {...h, members: h.members.map(swap)} : h)}),
    };
}

async function repointExchanges(fromId, toId) {
    const exchangesCol = await getExchangesCollection();
    const exchanges = await exchangesCol.find({participants: fromId}).toArray();
    // One update per exchange, so an interrupted merge never leaves an exchange half-moved.
    for (const exchange of exchanges) {
        await exchangesCol.updateOne({_id: exchange._id}, {$set: repointedFields(exchange, fromId, toId)});
    }
    const organizerCols = [exchangesCol, await getLinkExchangesCollection(), await getResultsExchangesCollection()];
    await Promise.all(organizerCols.map(col => col.updateMany({organizer: fromId}, {$set: {organizer: toId}})));
}

// Earlier lists win when two entries share a url.
function unionByUrl(...lists) {
    const seen = new Set();
    return lists.flatMap(list => list ?? []).filter(({url}) => !seen.has(url) && seen.add(url));
}

// The mistyped account is deleted last, so a merge that fails partway can be run again.
async function mergeInto(survivor, mistyped) {
    await repointExchanges(mistyped._id, survivor._id);

    const usersCol = await getUsersCollection();
    const currency = survivor.currency ?? mistyped.currency;
    const merged = await usersCol.findOneAndUpdate(
        {_id: survivor._id},
        {$set: {
            name: mistyped.name,
            wishlists: unionByUrl(survivor.wishlists, mistyped.wishlists),
            wishItems: unionByUrl(survivor.wishItems, mistyped.wishItems),
            ...(currency && {currency}),
        }},
        {returnDocument: "after"},
    );
    await usersCol.deleteOne({_id: mistyped._id});
    return merged;
}

// Returns the up-to-date user to send to: after a merge, the surviving account.
export async function applyEmailCorrection(user, newEmail, plan) {
    if (plan.action === "refuse") throw new Error(plan.reason);
    if (plan.action === "none") return user;
    if (plan.action === "merge") return mergeInto(plan.existingUser, user);

    const usersCol = await getUsersCollection();
    return usersCol.findOneAndUpdate(
        {_id: user._id},
        {$set: {email: normalizeEmail(newEmail)}},
        {returnDocument: "after"},
    );
}
