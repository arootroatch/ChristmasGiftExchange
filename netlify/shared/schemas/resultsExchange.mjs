import {z} from "zod";
import {ObjectId} from "mongodb";

const objectIdSchema = z.instanceof(ObjectId);

// An exchange whose results were emailed only to the organizer ("Send Me the Results"),
// so participants are names without email addresses.
export const resultsExchangeSchema = z.object({
    _id: objectIdSchema.optional(),
    exchangeId: z.string(),
    createdAt: z.date(),
    organizer: objectIdSchema,
    isSecretSanta: z.boolean(),
    houses: z.array(z.object({
        name: z.string(),
        members: z.array(z.string()),
    })),
    participants: z.array(z.string()),
    assignments: z.array(z.object({
        giver: z.string(),
        recipient: z.string(),
    })),
});

export const collection = 'resultsExchanges';

export const indexes = [
    {key: {exchangeId: 1}, options: {unique: true}},
    {key: {organizer: 1}},
    {key: {createdAt: 1}},
];
