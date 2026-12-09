import {getLinkExchangesCollection} from "../shared/db.mjs";
import {apiHandler, validateBody, requestEndpoint, getOptionalUser} from "../shared/middleware.mjs";
import {badRequest, error as errorResponse, ok} from "../shared/responses.mjs";
import {logger} from "../shared/logger.mjs";
import {sendOrganizerGuide} from "../shared/organizerNotification.mjs";
import {z} from "zod";

const DUPLICATE_KEY = 11000;

const houseInputSchema = z.object({
    id: z.string().optional(),
    name: z.string().max(200),
    members: z.array(z.string().max(200)).max(100),
});

const participantInputSchema = z.object({
    name: z.string().max(200),
    recipient: z.string().max(200),
});

function validateUniqueNames(ctx) {
    const names = ctx.value.participants.map(p => p.name);
    if (new Set(names).size !== names.length) {
        ctx.issues.push({code: "custom", message: "Participant names must be unique", path: ["participants"]});
    }
}

function validateRecipientsExist(ctx) {
    const names = new Set(ctx.value.participants.map(p => p.name));
    ctx.value.participants.forEach((p, i) => {
        if (!names.has(p.recipient)) {
            ctx.issues.push({code: "custom", message: `Recipient "${p.recipient}" is not a participant`, path: ["participants", i, "recipient"]});
        }
    });
}

const linkExchangePostRequestSchema = z.object({
    exchangeId: z.uuid(),
    houses: z.array(houseInputSchema).max(100),
    participants: z.array(participantInputSchema).max(100),
    // Omitted by pages loaded before this field existed; they always saved for a signed-in organizer.
    saveForOrganizer: z.boolean().default(true),
}).check(validateUniqueNames)
  .check(validateRecipientsExist);

// A resubmit (e.g. after a lost response) carries the same draw; treat it as already done.
function isSameDraw(existing, data) {
    const pairs = participants => JSON.stringify(participants.map(p => [p.name, p.recipient]));
    return pairs(existing.participants) === pairs(data.participants);
}

function resubmitResponse(existing, data) {
    return isSameDraw(existing, data)
        ? ok({exchangeId: data.exchangeId})
        : errorResponse(409, "This exchange was already saved with a different draw. Please start a new exchange.");
}

export const handler = apiHandler("POST", async (event) => {
    const {data, error} = validateBody(linkExchangePostRequestSchema, event);
    if (error) return badRequest(error);

    const linkExchangesCol = await getLinkExchangesCollection();
    const existing = await linkExchangesCol.findOne({exchangeId: data.exchangeId});
    if (existing) return resubmitResponse(existing, data);

    const organizer = data.saveForOrganizer ? await getOptionalUser(event) : null;

    const doc = {
        exchangeId: data.exchangeId,
        createdAt: new Date(),
        houses: data.houses.map(h => ({name: h.name, members: h.members})),
        participants: data.participants.map(p => ({name: p.name, recipient: p.recipient, hasDrawn: false})),
        ...(organizer && {organizer: organizer._id}),
    };
    try {
        await linkExchangesCol.insertOne(doc);
    } catch (insertError) {
        if (insertError.code !== DUPLICATE_KEY) throw insertError;
        // A concurrent identical request inserted between our check and our insert.
        return resubmitResponse(await linkExchangesCol.findOne({exchangeId: data.exchangeId}), data);
    }

    if (organizer) {
        await sendOrganizerGuide({user: organizer, mode: "link", participantCount: data.participants.length, exchangeId: data.exchangeId});
    }

    logger.info("Link exchange created", {endpoint: requestEndpoint(event), ip: event.ip, exchangeId: data.exchangeId, participantCount: data.participants.length});

    return ok({exchangeId: data.exchangeId});
}, {maxRequests: 3, windowMs: 60000});
