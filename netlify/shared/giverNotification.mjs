import {getUsersCollection, getExchangesCollection} from "./db.mjs";

export {sendNotificationEmail, sendBatchNotificationEmails} from "./emailDispatch.mjs";
import {sendBatchNotificationEmails} from "./emailDispatch.mjs";

import "./emailProviders/dev.mjs";
import "./emailProviders/postmark.mjs";

export const RECIPIENT_SUBJECT = "Your gift exchange recipient name has arrived!";

export async function forEachGiverOf(recipientUser, callback) {
    const exchangesCol = await getExchangesCollection();
    const usersCol = await getUsersCollection();

    const exchange = await exchangesCol.findOne(
        {"assignments.recipientId": recipientUser._id},
        {sort: {createdAt: -1}}
    );

    if (!exchange) return;

    for (const assignment of exchange.assignments) {
        if (assignment.recipientId.equals(recipientUser._id)) {
            const giver = await usersCol.findOne({_id: assignment.giverId});
            if (giver) {
                await callback({giver, exchange});
            }
        }
    }
}

// Names aren't unique among saved users, so callers working from the database set giverEmail on each assignment.
export async function sendBatchEmails(participants, assignments, _userByEmail, _exchangeId) {
    const messages = assignments.map(assignment => {
        return {
            to: assignment.giverEmail ?? participants.find(p => p.name === assignment.giver).email,
            templateName: "secret-santa",
            subject: RECIPIENT_SUBJECT,
            parameters: {
                name: assignment.giver,
                recipient: assignment.recipient,
            },
        };
    });

    return await sendBatchNotificationEmails(messages);
}

let _requestOrigin = null;

export function setRequestOrigin(event) {
    _requestOrigin = event?.rawUrl ? new URL(event.rawUrl).origin : null;
}
