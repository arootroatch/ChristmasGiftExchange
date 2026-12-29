import {
    getExchangesCollection,
    getLinkExchangesCollection,
    getResultsExchangesCollection,
    getUsersCollection,
} from "./db.mjs";

// Finds or creates the user with this email, and gives them this name.
export async function upsertParticipant(usersCol, {name, email}) {
    return usersCol.findOneAndUpdate(
      {email},
      {
          $set: {name, email},
          $setOnInsert: {
              wishlists: [],
              wishItems: [],
          },
      },
      {upsert: true, returnDocument: "after"}
    );
}

// Returns users keyed by participant name, so names must be unique.
export async function upsertParticipants(usersCol, participants) {
    const userMap = {};
    for (const participant of participants) {
        userMap[participant.name] = await upsertParticipant(usersCol, participant);
    }
    return userMap;
}

async function isInAnyExchange(userId) {
    const [exchangesCol, linkExchangesCol, resultsExchangesCol] = await Promise.all([
        getExchangesCollection(), getLinkExchangesCollection(), getResultsExchangesCollection(),
    ]);
    const found = await Promise.all([
        exchangesCol.findOne({$or: [{participants: userId}, {organizer: userId}]}),
        linkExchangesCol.findOne({organizer: userId}),
        resultsExchangesCol.findOne({organizer: userId}),
    ]);
    return found.some(Boolean);
}

// Deletes only users with no exchanges and no wishlist, so a real account is never lost.
export async function removeUnusedUsers(userIds) {
    const usersCol = await getUsersCollection();
    for (const _id of userIds) {
        if (await isInAnyExchange(_id)) continue;
        await usersCol.deleteOne({_id, "wishlists.0": {$exists: false}, "wishItems.0": {$exists: false}});
    }
}
