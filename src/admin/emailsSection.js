import * as snackbar from '../Snackbar.js';
import {escape, selectElement} from '../utils.js';
import {initUserSearch} from './userSearch.js';

const MODE_LABELS = {
    'secret-santa': 'Secret Santa',
    'quick-match': 'Gift exchange',
    'link': 'Link draw',
    'results-only': 'Results only',
};

const normalize = email => email.trim().toLowerCase();

//region Templates

function emailsLayout() {
    return `
        <header class="admin-header">
            <h1>Emails</h1>
            <span class="admin-header-badge">Admin</span>
        </header>
        <div class="admin-main">
            <div class="admin-toolbar">
                <input type="search" id="emails-search" class="admin-users-search" placeholder="Search by name or email" aria-label="Search for a person to email">
            </div>
            <div id="emails-users" class="emails-users"></div>
            <div id="emails-composer"></div>
        </div>`;
}

function usersTable(users) {
    if (users.length === 0) return '<div class="admin-empty">No users found.</div>';
    return `
        <div class="admin-table-wrap">
            <table class="admin-table">
                <thead><tr><th>Name</th><th>Email</th><th></th></tr></thead>
                <tbody>${users.map(user => `
                    <tr>
                        <td>${escape(user.name)}</td>
                        <td class="emails-address">${escape(user.email)}</td>
                        <td><button type="button" class="admin-btn admin-btn-inline" data-email-user-id="${escape(user._id)}">Select</button></td>
                    </tr>`).join('')}
                </tbody>
            </table>
        </div>`;
}

function exchangeLabel({createdAt, mode, organizerName}) {
    const parts = [new Date(createdAt).toLocaleDateString(), MODE_LABELS[mode]];
    if (organizerName) parts.push(`organized by ${organizerName}`);
    return parts.join(' · ');
}

const optionsTemplate = (items, valueOf, labelOf) =>
    items.map((item, i) => `<option value="${escape(valueOf(item, i))}">${escape(labelOf(item))}</option>`).join('');

const templateOptions = ({templates}) => optionsTemplate(templates, t => t.name, t => t.label);

function composerTemplate({user, exchanges}) {
    if (exchanges.length === 0) return '<div class="admin-empty">No emails can be resent to this person.</div>';
    return `
        <h2 class="emails-heading">Email ${escape(user.name)}</h2>
        <fieldset id="emails-form" class="admin-filters emails-form">
            <div class="admin-filter-row">
                <div class="admin-filter-group admin-filter-grow">
                    <label for="emails-exchange">Exchange</label>
                    <select id="emails-exchange">${optionsTemplate(exchanges, (_, i) => String(i), exchangeLabel)}</select>
                </div>
                <div class="admin-filter-group admin-filter-grow">
                    <label for="emails-template">Email</label>
                    <select id="emails-template">${templateOptions(exchanges[0])}</select>
                </div>
            </div>
            <div class="admin-filter-row">
                <div class="admin-filter-group admin-filter-grow">
                    <label for="emails-to">Send to</label>
                    <input type="email" id="emails-to" autocomplete="off">
                </div>
                <div class="admin-filter-group">
                    <button type="button" id="emails-send" class="admin-btn admin-btn-inline" disabled>Send</button>
                </div>
            </div>
            <p id="emails-note" class="emails-note" hidden>This will update the address on ${escape(user.name)}'s account.</p>
            <div id="emails-confirm" class="emails-confirm" role="alert" hidden></div>
        </fieldset>
        <p class="emails-subject">Subject: <strong id="emails-subject"></strong></p>
        <iframe id="emails-preview" class="emails-preview" title="Email preview" sandbox=""></iframe>`;
}

function confirmTemplate(oldEmail, newEmail, {action, exchangeCount, existingName}) {
    const exchanges = `${exchangeCount} ${exchangeCount === 1 ? 'exchange' : 'exchanges'}`;
    const merge = action === 'merge'
        ? `<p>${escape(newEmail)} already belongs to ${escape(existingName)}. The two accounts will be merged, and this can't be undone.</p>`
        : '';
    return `
        <p>Change ${escape(oldEmail)} to ${escape(newEmail)}? This account is in ${exchanges}.</p>
        ${merge}
        <button type="button" id="emails-confirm-yes" class="admin-btn admin-btn-inline">${action === 'merge' ? 'Merge and send' : 'Update and send'}</button>
        <button type="button" id="emails-confirm-no" class="admin-btn admin-btn-inline">Cancel</button>`;
}

//endregion

//region Requests

// Resolves to {ok, data}; data.error is always set when ok is false.
async function request(url, fallbackMessage, options) {
    try {
        const response = await fetch(url, options);
        const data = await response.json();
        return response.ok ? {ok: true, data} : {ok: false, data: {...data, error: data.error || fallbackMessage}};
    } catch {
        return {ok: false, data: {error: fallbackMessage}};
    }
}

const fetchOptions = userId => request(
    `/.netlify/functions/api-admin-email-options-get?${new URLSearchParams({userId})}`,
    'Failed to load exchanges');

const fetchPreview = params => request(
    `/.netlify/functions/api-admin-email-preview-get?${new URLSearchParams(params)}`,
    'Failed to load preview');

const postEmail = body => request('/.netlify/functions/api-admin-email-post', 'Failed to send email', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
});

//endregion

// Each selected person gets their own composer and elements, so a request that finishes after
// another person is selected can only touch the composer that started it.
function openComposer(container, {user, exchanges}, onCorrected) {
    const root = document.createElement('div');
    root.innerHTML = composerTemplate({user, exchanges});
    container.replaceChildren(root);
    if (exchanges.length === 0) return;

    const find = id => root.querySelector(`#${id}`);
    const [form, exchangeSelect, templateSelect, toInput, sendButton, note, confirmBox, subject, frame] =
        ['form', 'exchange', 'template', 'to', 'send', 'note', 'confirm', 'subject', 'preview'].map(name => find(`emails-${name}`));

    let saved = {userId: user._id, email: user.email};
    let latestPreview = 0;
    let previewReady = false;
    let busy = false;

    const selectedExchange = () => exchanges[Number(exchangeSelect.value)];
    const isCorrection = () => normalize(toInput.value) !== normalize(saved.email);

    function selection() {
        const {exchangeId, mode} = selectedExchange();
        return {userId: saved.userId, exchangeId, mode, template: templateSelect.value};
    }

    function updateControls() {
        const correcting = toInput.value.trim() !== '' && isCorrection();
        form.disabled = busy;
        sendButton.disabled = busy || !previewReady || toInput.value.trim() === '' || !confirmBox.hidden;
        sendButton.textContent = correcting ? 'Update address and send' : 'Send';
        note.hidden = !correcting;
    }

    function closeConfirmation() {
        confirmBox.hidden = true;
        confirmBox.innerHTML = '';
        updateControls();
    }

    async function loadPreview() {
        const previewId = ++latestPreview;
        previewReady = false;
        subject.textContent = '';
        frame.setAttribute('srcdoc', '');
        closeConfirmation();
        const {ok, data} = await fetchPreview(selection());
        if (previewId !== latestPreview || !root.isConnected) return;
        if (!ok) {
            snackbar.showError(data.error);
            return;
        }
        subject.textContent = data.subject;
        frame.setAttribute('srcdoc', data.html);
        previewReady = true;
        updateControls();
    }

    async function whileBusy(action) {
        if (busy) return;
        busy = true;
        updateControls();
        try {
            await action();
        } finally {
            busy = false;
            updateControls();
        }
    }

    // The account can change even when sending fails, so later sends must use what the server returned.
    function adoptSavedAccount({userId, email}) {
        const corrected = userId !== saved.userId || email !== saved.email;
        saved = {userId, email};
        toInput.value = email;
        if (corrected) onCorrected();
    }

    async function send({confirmedMerge}) {
        const {ok, data} = await postEmail({...selection(), email: normalize(toInput.value), confirmedMerge});
        closeConfirmation();
        if (data.userId) adoptSavedAccount(data);
        if (ok) snackbar.showSuccess(`Email sent to ${data.email}`);
        else snackbar.showError(data.error);
    }

    function askToConfirm(correction) {
        confirmBox.innerHTML = confirmTemplate(saved.email, normalize(toInput.value), correction);
        confirmBox.hidden = false;
        find('emails-confirm-no').addEventListener('click', closeConfirmation);
        find('emails-confirm-yes').addEventListener('click', () =>
            whileBusy(() => send({confirmedMerge: correction.action === 'merge'})));
    }

    async function checkCorrection() {
        const {ok, data} = await fetchPreview({...selection(), email: normalize(toInput.value)});
        if (!ok) return snackbar.showError(data.error);
        if (data.correction.action === 'refuse') return snackbar.showError(data.correction.reason);
        askToConfirm(data.correction);
    }

    exchangeSelect.addEventListener('change', () => {
        templateSelect.innerHTML = templateOptions(selectedExchange());
        loadPreview();
    });
    templateSelect.addEventListener('change', loadPreview);
    toInput.addEventListener('input', closeConfirmation);
    sendButton.addEventListener('click', () =>
        whileBusy(() => isCorrection() ? checkCorrection() : send({confirmedMerge: false})));

    toInput.value = saved.email;
    loadPreview();
}

export function render(container) {
    container.innerHTML = emailsLayout();
    const results = selectElement('#emails-users');
    const composer = selectElement('#emails-composer');
    const refreshSearch = initUserSearch({input: selectElement('#emails-search'), container: results, renderUsers: usersTable});

    let latestSelection = 0;
    results.addEventListener('click', async (e) => {
        const button = e.target.closest('[data-email-user-id]');
        if (!button) return;
        const selectionId = ++latestSelection;
        const {ok, data} = await fetchOptions(button.dataset.emailUserId);
        if (selectionId !== latestSelection) return;
        if (!ok) {
            snackbar.showError(data.error);
            return;
        }
        openComposer(composer, data, refreshSearch);
        composer.scrollIntoView?.({behavior: 'smooth', block: 'start'});
    });
}
