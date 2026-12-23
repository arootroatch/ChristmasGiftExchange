import {getUsersCollection, getExchangesCollection, getLinkExchangesCollection, getResultsExchangesCollection} from "./db.mjs";
import {RECIPIENT_SUBJECT} from "./giverNotification.mjs";
import {organizerGuideParams} from "./organizerNotification.mjs";
import {subject as organizerGuideSubject} from "./emails/organizerGuide.mjs";

export const CANNOT_REBUILD = "That email can't be rebuilt from this exchange";

const UNKNOWN_NAME = "Unknown";

const labels = {
    "secret-santa": "Recipient assignment",
    "results-summary": "Results summary",
    "organizer-guide": "Organizer guide",
};

const isOrganizer = (exchange, user) => exchange.organizer?.equals(user._id) ?? false;

function emailedNames(exchange, usersById) {
    const nameOf = id => usersById.get(id.toString())?.name ?? UNKNOWN_NAME;
    return exchange.assignments.map(a => ({giver: nameOf(a.giverId), recipient: nameOf(a.recipientId)}));
}

function recipientOf(user, exchange, usersById) {
    const assignment = exchange.assignments.find(a => a.giverId.equals(user._id));
    return assignment && usersById.get(assignment.recipientId.toString());
}

// The draw page can save the same exchangeId as both a link and a results-only exchange,
// so an exchange is identified by its mode as well as its id.
const sources = [
    {
        getCollection: getExchangesCollection,
        involving: user => ({$or: [{participants: user._id}, {organizer: user._id}]}),
        modeOf: exchange => exchange.isSecretSanta ? "secret-santa" : "quick-match",
        userIdsIn: exchange => exchange.assignments.flatMap(a => [a.giverId, a.recipientId]),
        assignmentNames: emailedNames,
        organizerTemplates: ["results-summary", "organizer-guide"],
        recipientOf,
    },
    {
        getCollection: getLinkExchangesCollection,
        involving: user => ({organizer: user._id}),
        modeOf: () => "link",
        organizerTemplates: ["organizer-guide"],
    },
    {
        getCollection: getResultsExchangesCollection,
        involving: user => ({organizer: user._id}),
        modeOf: () => "results-only",
        assignmentNames: exchange => exchange.assignments,
        organizerTemplates: ["results-summary"],
    },
];

async function loadUsersById(source, exchanges) {
    const ids = exchanges.flatMap(ex => [...(source.userIdsIn?.(ex) ?? []), ...(ex.organizer ? [ex.organizer] : [])]);
    const usersCol = await getUsersCollection();
    const users = await usersCol.find({_id: {$in: ids}}).toArray();
    return new Map(users.map(u => [u._id.toString(), u]));
}

// Finds the user's exchanges, each paired with what's needed to build its emails.
async function findExchanges(user, filter = {}) {
    const found = await Promise.all(sources.map(async source => {
        const col = await source.getCollection();
        const exchanges = await col.find({...source.involving(user), ...filter}).toArray();
        const usersById = await loadUsersById(source, exchanges);
        return exchanges.map(exchange => ({source, exchange, usersById, mode: source.modeOf(exchange)}));
    }));
    return found.flat();
}

function availableTemplates(user, {source, exchange, usersById}) {
    return [
        ...(source.recipientOf?.(user, exchange, usersById) ? ["secret-santa"] : []),
        ...(isOrganizer(exchange, user) ? source.organizerTemplates : []),
    ];
}

const builders = {
    "secret-santa": (user, {source, exchange, usersById}) => ({
        subject: RECIPIENT_SUBJECT,
        parameters: {name: user.name, recipient: source.recipientOf(user, exchange, usersById).name},
    }),
    // The guide is always included: without it the template claims to be the only copy of the results.
    "results-summary": (user, found) => ({
        subject: "Your Gift Exchange Results",
        parameters: {
            name: user.name,
            assignments: found.source.assignmentNames(found.exchange, found.usersById),
            organizerGuide: guideParams(user, found),
        },
    }),
    "organizer-guide": (user, found) => ({
        subject: organizerGuideSubject(found.mode),
        parameters: guideParams(user, found),
    }),
};

function guideParams(user, {exchange, mode}) {
    return organizerGuideParams({user, mode, participantCount: exchange.participants.length, exchangeId: exchange.exchangeId});
}

export async function listResendOptions(user) {
    const found = await findExchanges(user);
    return found
        .map(item => ({
            exchangeId: item.exchange.exchangeId,
            createdAt: item.exchange.createdAt,
            mode: item.mode,
            organizerName: item.usersById.get(item.exchange.organizer?.toString())?.name ?? null,
            templates: availableTemplates(user, item).map(name => ({name, label: labels[name]})),
        }))
        .filter(option => option.templates.length > 0)
        .sort((a, b) => b.createdAt - a.createdAt);
}

export async function buildResendEmail({user, exchangeId, mode, template}) {
    const found = (await findExchanges(user, {exchangeId})).find(item => item.mode === mode);
    if (!found || !availableTemplates(user, found).includes(template)) return null;
    return {templateName: template, ...builders[template](user, found)};
}

// An interrupted merge can leave the exchange already moved to the surviving account.
// Building from that account lets the same request be repeated to finish the merge.
export async function buildEmailForCorrection({user, plan, ...email}) {
    const built = await buildResendEmail({...email, user});
    if (built || plan?.action !== "merge") return built;
    return buildResendEmail({...email, user: {...plan.existingUser, name: user.name}});
}
