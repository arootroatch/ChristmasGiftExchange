import {z} from "zod";
import {apiHandler, validateBody} from "../shared/middleware.mjs";
import {badRequest, ok, forbidden, notFound} from "../shared/responses.mjs";
import {sendNotificationEmail} from "../shared/giverNotification.mjs";
import {getUsersCollection, getExchangesCollection, getResultsExchangesCollection} from "../shared/db.mjs";
import {organizerGuideParams} from "../shared/organizerNotification.mjs";

const assignmentSchema = z.object({
    giver: z.string().min(1),
    recipient: z.string().min(1),
});

const exchangeIdRequestSchema = z.strictObject({
    exchangeId: z.string(),
});

const assignmentsRequestSchema = z.object({
    assignments: z.array(assignmentSchema).min(1).max(50),
    // Sent together to save the exchange under the organizer; older pages send assignments only.
    exchangeId: z.uuid().optional(),
    isSecretSanta: z.boolean().default(false),
    houses: z.array(z.object({
        name: z.string().max(200),
        members: z.array(z.string().max(200)).max(100),
    })).max(100).default([]),
});

// Assignments first: a body with both assignments and exchangeId is a save, not a lookup.
const requestSchema = z.union([assignmentsRequestSchema, exchangeIdRequestSchema]);

async function saveResultsExchange(data, user) {
    const resultsExchangesCol = await getResultsExchangesCollection();
    await resultsExchangesCol.updateOne(
        {exchangeId: data.exchangeId},
        {$setOnInsert: {
            exchangeId: data.exchangeId,
            createdAt: new Date(),
            organizer: user._id,
            isSecretSanta: data.isSecretSanta,
            houses: data.houses.map(h => ({name: h.name, members: h.members})),
            participants: data.assignments.map(a => a.giver),
            assignments: data.assignments.map(a => ({giver: a.giver, recipient: a.recipient})),
        }},
        {upsert: true},
    );
}

async function resolveAssignmentsFromExchange(exchangeId, user) {
    const exchangesCol = await getExchangesCollection();
    const exchange = await exchangesCol.findOne({exchangeId});
    if (!exchange) return {error: notFound("Exchange not found")};

    if (!exchange.organizer || !exchange.organizer.equals(user._id)) {
        return {error: forbidden("Only the organizer can send results emails")};
    }

    const participantIds = [...new Set(exchange.assignments.flatMap(a => [a.giverId, a.recipientId]))];
    const usersCol = await getUsersCollection();
    const participants = await usersCol.find({_id: {$in: participantIds}}).toArray();
    const idToName = {};
    participants.forEach(p => { idToName[p._id.toString()] = p.name; });

    return {
        assignments: exchange.assignments.map(a => ({
            giver: idToName[a.giverId.toString()],
            recipient: idToName[a.recipientId.toString()],
        })),
    };
}

export const handler = apiHandler("POST", async (event) => {
    const {data, error} = validateBody(requestSchema, event);
    if (error) return badRequest(error);

    const user = event.user;

    let assignments;
    let organizerGuide;
    if (!("assignments" in data)) {
        const result = await resolveAssignmentsFromExchange(data.exchangeId, user);
        if (result.error) return result.error;
        assignments = result.assignments;
    } else {
        assignments = data.assignments;
        if (data.exchangeId) {
            await saveResultsExchange(data, user);
            organizerGuide = organizerGuideParams({user, mode: "results-only", participantCount: assignments.length, exchangeId: data.exchangeId});
        }
    }

    await sendNotificationEmail(
        "results-summary",
        user.email,
        "Your Gift Exchange Results",
        {name: user.name, assignments, organizerGuide}
    );

    return ok({success: true});
}, {auth: true, maxRequests: 5, windowMs: 60000});
