// Finds or creates a user per participant email. Returns users keyed by participant name.
export async function upsertParticipants(usersCol, participants) {
    const userMap = {};
    for (const participant of participants) {
        userMap[participant.name] = await usersCol.findOneAndUpdate(
          {email: participant.email},
          {
              $set: {name: participant.name, email: participant.email},
              $setOnInsert: {
                  wishlists: [],
                  wishItems: [],
              },
          },
          {upsert: true, returnDocument: "after"}
        );
    }
    return userMap;
}
