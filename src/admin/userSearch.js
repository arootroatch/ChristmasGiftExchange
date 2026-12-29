import * as snackbar from '../Snackbar.js';

const SEARCH_DEBOUNCE_MS = 300;

/**
 * Searches users as the admin types and shows the results in `container`.
 * renderUsers(users) returns the results' HTML. Returns a function that repeats the current search.
 */
export function initUserSearch({input, container, renderUsers}) {
    let latestRequest = 0;
    let timer;

    async function search() {
        const requestId = ++latestRequest;
        let res;
        try {
            res = await fetch(`/.netlify/functions/api-admin-users-get?q=${encodeURIComponent(input.value.trim())}`);
        } catch {
            if (requestId === latestRequest) snackbar.showError('Failed to load users');
            return;
        }
        if (requestId !== latestRequest) return;
        if (res.status === 403) {
            container.innerHTML = '<div class="admin-empty">Access denied.</div>';
            return;
        }
        if (!res.ok) {
            snackbar.showError('Failed to load users');
            return;
        }
        const {users} = await res.json();
        if (requestId !== latestRequest) return;
        container.innerHTML = renderUsers(users);
    }

    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(search, SEARCH_DEBOUNCE_MS);
    });
    search();
    return search;
}
