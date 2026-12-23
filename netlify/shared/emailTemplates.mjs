const templateModules = {
    "secret-santa": () => import("./emails/secretSanta.mjs"),
    "results-summary": () => import("./emails/resultsSummary.mjs"),
    "wishlist-notification": () => import("./emails/wishlistNotification.mjs"),
    "contact-info": () => import("./emails/contactInfo.mjs"),
    "error-alert": () => import("./emails/errorAlert.mjs"),
    "verification-code": () => import("./emails/verificationCode.mjs"),
    "organizer-guide": () => import("./emails/organizerGuide.mjs"),
};

export async function renderEmail(templateName, parameters) {
    const loadModule = templateModules[templateName];
    if (!loadModule) {
        throw new Error(`Unknown email template: ${templateName}`);
    }
    const {render} = await loadModule();
    return render(parameters);
}
