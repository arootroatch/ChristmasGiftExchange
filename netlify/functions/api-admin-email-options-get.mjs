import {z} from "zod";
import {apiHandler, validateQuery} from "../shared/middleware.mjs";
import {ok, badRequest, notFound} from "../shared/responses.mjs";
import {findUserById} from "../shared/sessionUser.mjs";
import {listResendOptions} from "../shared/resendableEmails.mjs";

const optionsQuerySchema = z.object({userId: z.string()});

export const handler = apiHandler("GET", async (event) => {
    const {data, error} = validateQuery(optionsQuerySchema, event);
    if (error) return badRequest(error);

    const user = await findUserById(data.userId);
    if (!user) return notFound("User not found");

    return ok({
        user: {_id: user._id, name: user.name, email: user.email},
        exchanges: await listResendOptions(user),
    });
}, {admin: true, maxRequests: 60, windowMs: 60000});
