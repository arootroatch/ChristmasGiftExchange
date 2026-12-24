import {z} from "zod";
import {emailInputSchema} from "../shared/email.mjs";
import {apiHandler, validateBody, requestEndpoint} from "../shared/middleware.mjs";
import {ok, badRequest, notFound, error as errorResponse} from "../shared/responses.mjs";
import {findUserById} from "../shared/sessionUser.mjs";
import {buildResendEmail, buildEmailForCorrection, CANNOT_REBUILD} from "../shared/resendableEmails.mjs";
import {planEmailCorrection, applyEmailCorrection} from "../shared/emailCorrection.mjs";
import {sendNotificationEmail} from "../shared/giverNotification.mjs";
import {logger} from "../shared/logger.mjs";

const DUPLICATE_KEY = 11000;
const CONFIRM_MERGE = "That address already has an account. Confirm to merge them.";

const resendRequestSchema = z.object({
    userId: z.string(),
    exchangeId: z.string(),
    mode: z.string(),
    template: z.string(),
    email: emailInputSchema,
    confirmedMerge: z.boolean().default(false),
});

async function correctEmail(user, plan, {email, confirmedMerge}) {
    if (plan.action === "refuse") return {conflict: plan.reason};
    if (plan.action === "merge" && !confirmedMerge) return {conflict: CONFIRM_MERGE};
    try {
        return {updatedUser: await applyEmailCorrection(user, email, plan)};
    } catch (error) {
        // Someone signed up with this address between the plan and the update.
        if (error.code === DUPLICATE_KEY) return {conflict: CONFIRM_MERGE};
        throw error;
    }
}

export const handler = apiHandler("POST", async (event) => {
    const {data, error} = validateBody(resendRequestSchema, event);
    if (error) return badRequest(error);

    const user = await findUserById(data.userId);
    if (!user) return notFound("User not found");
    const plan = await planEmailCorrection(user, data.email);
    // Checked before correcting anything, so a request that can't be sent changes nothing.
    if (!await buildEmailForCorrection({...data, user, plan})) return notFound(CANNOT_REBUILD);

    const {conflict, updatedUser} = await correctEmail(user, plan, data);
    if (conflict) return errorResponse(409, conflict);

    const userId = updatedUser._id.toString();
    const logContext = {
        endpoint: requestEndpoint(event), ip: event.ip,
        adminId: event.user._id.toString(), userId, exchangeId: data.exchangeId, template: data.template,
    };
    if (plan.action !== "none") {
        const correction = {...logContext, correction: plan.action, oldEmail: user.email, newEmail: updatedUser.email};
        if (plan.action === "merge") {
            // A merge can't be undone, so record what it removed, as a warning because the default log level drops info.
            await logger.warn("Admin corrected email", {...correction, deletedUserId: user._id.toString(), replacedName: plan.existingUser.name});
        } else {
            await logger.info("Admin corrected email", correction);
        }
    }

    const result = {userId, email: updatedUser.email, correction: plan.action};
    const {templateName, subject, parameters} = await buildResendEmail({...data, user: updatedUser});
    try {
        await sendNotificationEmail(templateName, updatedUser.email, subject, parameters);
    } catch (sendError) {
        // A warning, not an error: an error would email the admin about a failure already on their screen.
        await logger.warn("Admin resend failed", {...logContext, email: updatedUser.email, error: sendError.message});
        return {statusCode: 502, body: JSON.stringify({error: sendError.reason ?? sendError.message, ...result})};
    }

    await logger.info("Admin resent email", {...logContext, email: updatedUser.email});
    return ok({success: true, ...result});
}, {admin: true, maxRequests: 10, windowMs: 60000});
