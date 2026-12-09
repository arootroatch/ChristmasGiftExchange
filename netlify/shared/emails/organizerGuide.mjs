import {layout} from './layout.mjs';
import {escapeHtml} from './escapeHtml.mjs';
import {absoluteUrl, dashboardOrganizedPath, drawPath} from '../links.mjs';

// A personal note from Alex, tailored to the kind of exchange that was organized.
// mode: 'secret-santa' | 'quick-match' | 'link' | 'results-only'

const exchangeNames = {
    'secret-santa': 'a Secret Santa',
    'quick-match': 'a gift exchange',
    'link': 'a Names from a Hat draw',
    'results-only': 'a gift exchange',
};

const headings = {
    'secret-santa': 'your Secret Santa is all set!',
    'quick-match': 'your gift exchange is all set!',
    'link': 'your Names from a Hat exchange is ready to share!',
    'results-only': 'your gift exchange is saved!',
};

const subjects = {
    'secret-santa': 'Your Secret Santa is all set',
    'quick-match': 'Your gift exchange is all set',
    'link': 'Your Names from a Hat link is ready to share',
    'results-only': 'Your gift exchange is saved',
};

export function subject(mode) {
    return subjects[mode];
}

function paragraph(html) {
    return `
    <tr>
        <td style="padding: 0 50px 20px; font-size: 17px; line-height: 1.6; color: #333;">
            ${html}
        </td>
    </tr>`;
}

function shareLink(drawUrl) {
    const url = escapeHtml(drawUrl);
    return `
    <tr>
        <td align="center" style="padding: 0 50px 20px;">
            <a href="${url}" style="display: inline-block; padding: 12px 16px; background: #f5f0eb; border: 1px solid #e0d8cc; border-radius: 8px; font-size: 16px; color: #69292a; word-break: break-all;">${url}</a>
        </td>
    </tr>`;
}

const blurNote = "I keep each person's recipient blurred until you click Reveal, so you only spoil the surprise for the people who need help.";

const lostEmailNote = "If someone can't find their email (it happens every year!), they don't have to wait on you. They can open the participant dashboard, confirm their email address with a one-time code, and see who they're buying for.";

const reuseNote = "And when next year rolls around, choose Reuse Exchange in your dashboard. You'll start with the same names and households already filled in.";

const notes = {
    'secret-santa': () => [
        paragraph(`Everyone should have an email by now telling them who they drew. ${lostEmailNote}`),
        paragraph(`If they still need a hand, you can look them up yourself under Exchanges You Organized in your dashboard. ${blurNote}`),
        paragraph("One thing worth passing along to your group: everyone can add wishlists, specific items and shipping details in their dashboard. Whoever drew them sees all of it, and the secret stays safe."),
        paragraph(reuseNote),
    ],
    'quick-match': () => [
        paragraph(`Everyone should have an email by now telling them who they drew. ${lostEmailNote}`),
        paragraph("You can also see the full results anytime under Exchanges You Organized in your dashboard."),
        paragraph(reuseNote),
    ],
    'link': ({drawUrl}) => [
        paragraph("Here's your link, so it's somewhere easy to find:"),
        shareLink(drawUrl),
        paragraph("Send it to everyone in the exchange. Each person opens it, picks their name, and sees who they're buying for."),
        paragraph("Wondering who's done it yet? Open Exchanges You Organized in your dashboard. Anyone who hasn't drawn yet is marked \"hasn't drawn yet\", so you know exactly who to nudge. If you ever lose the link, you can copy it again from there."),
        paragraph(`If someone forgets who they drew, you can look that up there too. ${blurNote}`),
        paragraph(reuseNote),
    ],
    'results-only': () => [
        paragraph("Since your participants weren't emailed, they can't look anything up themselves. So I've saved the results for you under Exchanges You Organized in your dashboard, and you won't lose them."),
        paragraph(reuseNote),
    ],
};

export function organizerGuideRows({mode, dashboardUrl, drawUrl}) {
    return [
        ...notes[mode]({drawUrl}),
        `
    <tr>
        <td align="center" style="padding: 10px 50px 30px;">
            <a href="${escapeHtml(dashboardUrl)}" style="display: inline-block; padding: 14px 32px; background-color: #198c0a; color: #fff; font-size: 18px; font-weight: bold; text-decoration: none; border-radius: 8px;">
                Open Your Dashboard
            </a>
        </td>
    </tr>`,
        paragraph("If anything goes sideways, just reply to this email. I'm happy to help."),
    ].join('');
}

export function render({name, mode, participantCount, dashboardUrl, drawUrl}) {
    return layout(`
    <tr>
        <td align="center" style="padding-top: 50px; padding-bottom: 30px; font-size: 36px; color: #69292a;">
            Hi ${escapeHtml(name)},<br/>${headings[mode]}
        </td>
    </tr>
    ${paragraph(`Thanks for organizing ${exchangeNames[mode]} for your group of ${Number(participantCount)}!`)}
    ${organizerGuideRows({mode, dashboardUrl, drawUrl})}`);
}

// Dev email preview: one entry per mode (results-only is previewed through resultsSummary).
export const variants = [
    {id: 'secret-santa', label: 'Secret Santa'},
    {id: 'quick-match', label: 'Quick Match'},
    {id: 'link', label: 'Names from a Hat'},
];

export async function getData(db, mode = 'link') {
    const user = await db.collection('users').findOne();
    return {
        name: user.name,
        mode,
        participantCount: 8,
        dashboardUrl: absoluteUrl(dashboardOrganizedPath()),
        ...(mode === 'link' && {drawUrl: absoluteUrl(drawPath('00000000-0000-0000-0000-000000000000'))}),
    };
}
