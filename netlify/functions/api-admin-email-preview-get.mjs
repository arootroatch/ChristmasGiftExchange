import {z} from "zod";
import {emailInputSchema} from "../shared/email.mjs";
import {apiHandler, validateQuery} from "../shared/middleware.mjs";
import {ok, badRequest, notFound} from "../shared/responses.mjs";
import {findUserById} from "../shared/sessionUser.mjs";
import {buildResendEmail, CANNOT_REBUILD} from "../shared/resendableEmails.mjs";
import {planEmailCorrection} from "../shared/emailCorrection.mjs";
import {renderEmail} from "../shared/emailTemplates.mjs";

const previewQuerySchema = z.object({
    userId: z.string(),
    exchangeId: z.string(),
    mode: z.string(),
    template: z.string(),
    email: emailInputSchema.optional(),
});

async function describeCorrection(user, email) {
    const {action, exchangeCount, reason, existingUser} = await planEmailCorrection(user, email);
    return {
        action,
        exchangeCount,
        ...(reason && {reason}),
        ...(existingUser && {existingName: existingUser.name}),
    };
}

export const handler = apiHandler("GET", async (event) => {
    const {data, error} = validateQuery(previewQuerySchema, event);
    if (error) return badRequest(error);

    const user = await findUserById(data.userId);
    if (!user) return notFound("User not found");

    const email = await buildResendEmail({...data, user});
    if (!email) return notFound(CANNOT_REBUILD);

    return ok({
        subject: email.subject,
        html: await renderEmail(email.templateName, email.parameters),
        ...(data.email && {correction: await describeCorrection(user, data.email)}),
    });
}, {admin: true, maxRequests: 60, windowMs: 60000});
