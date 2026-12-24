import {z} from "zod";
import {emailInputSchema} from "../shared/email.mjs";
import {apiHandler, validateBody, requestEndpoint} from "../shared/middleware.mjs";
import {ok, badRequest, forbidden, notFound} from "../shared/responses.mjs";
import {sendBatchEmails} from "../shared/giverNotification.mjs";
import {getUsersCollection, getExchangesCollection} from "../shared/db.mjs";
import {logger} from "../shared/logger.mjs";
import {logEmailFailures} from "../shared/emailFailures.mjs";
import {removeUnusedUsers, upsertParticipant} from "../shared/participants.mjs";

const requestSchema = z.object({
    exchangeId: z.string(),
    participantEmails: z.array(emailInputSchema).optional(),
    corrections: z.array(z.object({from: emailInputSchema, to: emailInputSchema})).optional(),
});

function buildIdToUser(users) {
    return Object.fromEntries(users.map(u => [u._id.toString(), u]));
}

function resolveAssignments(assignments, idToUser, correct) {
    return assignments.map(a => ({
        giver: idToUser[a.giverId.toString()]?.name,
        giverEmail: correct(idToUser[a.giverId.toString()]?.email),
        recipient: idToUser[a.recipientId.toString()]?.name,
    }));
}

function toParticipantList(users) {
    return users.map(p => ({name: p.name, email: p.email}));
}

function applyEmailFilter(participants, assignments, emails) {
    const allEmails = new Set(participants.map(p => p.email));
    const invalid = emails.filter(e => !allEmails.has(e));
    if (invalid.length > 0) {
        return {error: badRequest(`Emails not found in exchange: ${invalid.join(', ')}`)};
    }
    const filterSet = new Set(emails);
    const filtered = participants.filter(p => filterSet.has(p.email));
    return {
        participants: filtered,
        assignments: assignments.filter(a => filterSet.has(a.giverEmail)),
    };
}

function correctEmails(participants, corrections) {
    const correctedEmails = new Map(corrections.map(c => [c.from, c.to]));
    const correct = email => correctedEmails.get(email) ?? email;
    return {correct, participants: participants.map(p => ({...p, email: correct(p.email)}))};
}

function hasDuplicateEmails(participants) {
    return new Set(participants.map(p => p.email)).size !== participants.length;
}

// Links the exchange to users with the corrected emails, then removes the mistyped users.
// Old users are never edited: one may be someone else's account, with its own sessions and data.
async function saveCorrections(exchange, participantUsers, correctedParticipants) {
    const usersCol = await getUsersCollection();
    const newIds = new Map();
    for (const [i, participant] of correctedParticipants.entries()) {
        const oldUser = participantUsers[i];
        if (participant.email === oldUser.email) continue;
        const newUser = await upsertParticipant(usersCol, participant);
        newIds.set(oldUser._id.toString(), newUser._id);
    }
    if (newIds.size === 0) return;

    const relink = id => newIds.get(id.toString()) ?? id;

    const exchangesCol = await getExchangesCollection();
    await exchangesCol.updateOne({exchangeId: exchange.exchangeId}, {$set: {
        participants: exchange.participants.map(relink),
        assignments: exchange.assignments.map(a => ({giverId: relink(a.giverId), recipientId: relink(a.recipientId)})),
        houses: exchange.houses.map(h => ({...h, members: h.members.map(relink)})),
    }});
    await removeUnusedUsers(participantUsers.filter(u => newIds.has(u._id.toString())).map(u => u._id));
}

function buildSendResult(total, emailsFailed, undeliverableEmails) {
    return {sent: total - emailsFailed.length, total, emailsFailed, undeliverableEmails};
}

async function fetchExchangeAsOrganizer(exchangeId, user) {
    const exchangesCol = await getExchangesCollection();
    const exchange = await exchangesCol.findOne({exchangeId});
    if (!exchange) return {error: notFound("Exchange not found")};
    if (!exchange.organizer || !exchange.organizer.equals(user._id)) {
        return {error: forbidden("Only the organizer can resend giver emails")};
    }
    return {exchange};
}

async function lookupParticipantUsers(assignments) {
    const usersCol = await getUsersCollection();
    const participantIds = [...new Set(assignments.flatMap(a => [a.giverId, a.recipientId]))];
    return usersCol.find({_id: {$in: participantIds}}).toArray();
}

export const handler = apiHandler("POST", async (event) => {
    const {data, error} = validateBody(requestSchema, event);
    if (error) return badRequest(error);

    const {exchange, error: exchangeError} = await fetchExchangeAsOrganizer(data.exchangeId, event.user);
    if (exchangeError) return exchangeError;

    const participantUsers = await lookupParticipantUsers(exchange.assignments);
    const idToUser = buildIdToUser(participantUsers);
    const allParticipants = toParticipantList(participantUsers);

    const {corrections = []} = data;
    const {correct, participants: correctedParticipants} = correctEmails(allParticipants, corrections);
    const allAssignments = resolveAssignments(exchange.assignments, idToUser, correct);
    if (hasDuplicateEmails(correctedParticipants)) return badRequest("Each participant must have a unique email address");

    const targetEmails = data.participantEmails ?? (corrections.length > 0 ? corrections.map(c => c.from) : null);

    const {participants, assignments, error: filterError} = targetEmails
        ? applyEmailFilter(correctedParticipants, allAssignments, targetEmails.map(correct))
        : {participants: correctedParticipants, assignments: allAssignments};
    if (filterError) return filterError;
    await saveCorrections(exchange, participantUsers, correctedParticipants);

    const userByEmail = Object.fromEntries(participantUsers.map(u => [u.email, u]));
    const {emailsFailed, undeliverableEmails, failures} = await sendBatchEmails(participants, assignments, userByEmail, data.exchangeId);

    logger.info("Giver retry initiated", {endpoint: requestEndpoint(event), ip: event.ip, exchangeId: data.exchangeId, sent: assignments.length - emailsFailed.length});

    await logEmailFailures("Giver retry", {endpoint: requestEndpoint(event), ip: event.ip, exchangeId: data.exchangeId}, {failures, undeliverableEmails});

    return ok(buildSendResult(assignments.length, emailsFailed, undeliverableEmails));
}, {auth: true, maxRequests: 5, windowMs: 60000});
