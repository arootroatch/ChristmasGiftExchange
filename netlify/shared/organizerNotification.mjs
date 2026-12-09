import {sendNotificationEmail} from "./giverNotification.mjs";
import {subject} from "./emails/organizerGuide.mjs";
import {absoluteUrl, dashboardOrganizedPath, drawPath} from "./links.mjs";
import {logger} from "./logger.mjs";

// mode: 'secret-santa' | 'quick-match' | 'link' | 'results-only'
export function organizerGuideParams({user, mode, participantCount, exchangeId}) {
    return {
        name: user.name,
        mode,
        participantCount,
        dashboardUrl: absoluteUrl(dashboardOrganizedPath()),
        ...(mode === "link" && {drawUrl: absoluteUrl(drawPath(exchangeId))}),
    };
}

// The exchange is already saved, so a failed guide is logged rather than failing the request.
export async function sendOrganizerGuide({user, mode, participantCount, exchangeId}) {
    try {
        await sendNotificationEmail(
            "organizer-guide",
            user.email,
            subject(mode),
            organizerGuideParams({user, mode, participantCount, exchangeId}),
        );
    } catch (error) {
        await logger.error("Organizer guide email failed", {exchangeId, mode, error: error.message});
    }
}
