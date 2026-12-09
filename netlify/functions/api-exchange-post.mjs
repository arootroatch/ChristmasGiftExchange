import {getExchangesCollection, getUsersCollection} from "../shared/db.mjs";
import {apiHandler, validateBody, requestEndpoint} from "../shared/middleware.mjs";
import {badRequest, ok} from "../shared/responses.mjs";
import {sendBatchEmails} from "../shared/giverNotification.mjs";
import {sendOrganizerGuide} from "../shared/organizerNotification.mjs";
import {logger} from "../shared/logger.mjs";
import {z} from "zod";
import {emailInputSchema} from "../shared/email.mjs";

const participantInputSchema = z.object({
    name: z.string(),
    email: emailInputSchema,
});

const assignmentInputSchema = z.object({
    giver: z.string(),
    recipient: z.string(),
});

const houseInputSchema = z.object({
    id: z.string().optional(),
    name: z.string(),
    members: z.array(z.string()),
});

function validateAssignmentNamesExist(ctx) {
    const names = new Set(ctx.value.participants.map(p => p.name));
    ctx.value.assignments.forEach((a, i) => {
        if (!names.has(a.giver)) {
            ctx.issues.push({
                code: "custom",
                message: `Assignment giver "${a.giver}" is not in participants`,
                path: ["assignments", i, "giver"],
            });
        }
        if (!names.has(a.recipient)) {
            ctx.issues.push({
                code: "custom",
                message: `Assignment recipient "${a.recipient}" is not in participants`,
                path: ["assignments", i, "recipient"],
            });
        }
    });
}

function validateUniqueEmails(ctx) {
    const emails = ctx.value.participants.map(p => p.email);
    const seen = new Set();
    for (const email of emails) {
        if (seen.has(email)) {
            ctx.issues.push({
                code: "custom",
                message: "All participant emails must be unique",
                path: ["participants"],
            });
            return;
        }
        seen.add(email);
    }
}

const exchangePostRequestSchema = z.object({
    exchangeId: z.string(),
    isSecretSanta: z.boolean(),
    houses: z.array(houseInputSchema),
    participants: z.array(participantInputSchema),
    assignments: z.array(assignmentInputSchema),
}).check(validateAssignmentNamesExist)
  .check(validateUniqueEmails);

async function upsertParticipants(usersCol, participants) {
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

function buildExchangeDoc(exchangeId, isSecretSanta, houses, participants, assignments, userMap) {
    return {
        exchangeId,
        createdAt: new Date(),
        isSecretSanta,
        houses: houses.map(h => ({
            name: h.name,
            members: h.members.map(name => userMap[name]._id),
        })),
        participants: participants.map(p => userMap[p.name]._id),
        assignments: assignments.map(a => ({
            giverId: userMap[a.giver]._id,
            recipientId: userMap[a.recipient]._id,
        })),
    };
}

function buildResponse(exchangeId, participants) {
    return {
        exchangeId,
        participants: participants.map(p => ({
            name: p.name,
            email: p.email,
        })),
    };
}

export const handler = apiHandler("POST", async (event) => {
    const {data, error} = validateBody(exchangePostRequestSchema, event);
    if (error) return badRequest(error);

    const usersCol = await getUsersCollection();
    const exchangesCol = await getExchangesCollection();

    const userMap = await upsertParticipants(usersCol, data.participants);
    const exchangeDoc = buildExchangeDoc(data.exchangeId, data.isSecretSanta, data.houses, data.participants, data.assignments, userMap);
    exchangeDoc.organizer = event.user._id;
    await exchangesCol.insertOne(exchangeDoc);

    const userByEmail = {};
    data.participants.forEach(p => {
        userByEmail[p.email] = userMap[p.name];
    });

    const {emailsFailed, failures} = await sendBatchEmails(data.participants, data.assignments, userByEmail, data.exchangeId);
    await sendOrganizerGuide({
        user: event.user,
        mode: data.isSecretSanta ? "secret-santa" : "quick-match",
        participantCount: data.participants.length,
        exchangeId: data.exchangeId,
    });

    logger.info("Exchange created", {endpoint: requestEndpoint(event), ip: event.ip, exchangeId: data.exchangeId, participantCount: data.participants.length});
    if (emailsFailed.length > 0) {
        await logger.error("Exchange email send failures", {endpoint: requestEndpoint(event), ip: event.ip, exchangeId: data.exchangeId, emailsFailed: failures});
    }

    return ok({...buildResponse(data.exchangeId, data.participants), emailsFailed});
}, {auth: true, maxRequests: 30, windowMs: 60000});
