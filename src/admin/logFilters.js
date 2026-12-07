// src/admin/logFilters.js
import {addEventListener, selectElement} from '../utils.js';

let currentPage = 1;
let onSearchFn;

function toLocalInput(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function applyInitialValues({level = '', type = '', message = '', from = '', to = ''}) {
    selectElement('#filter-level').value = level;
    selectElement('#filter-type').value = type;
    selectElement('#filter-message').value = message;
    selectElement('#filter-from').value = toLocalInput(from);
    selectElement('#filter-to').value = toLocalInput(to);
}

export function renderFilters(container, onSearch, initial = {}) {
    onSearchFn = onSearch;
    container.innerHTML = `
        <div class="admin-filters">
            <div class="admin-filter-row">
                <div class="admin-filter-group">
                    <label for="filter-level">Level</label>
                    <select id="filter-level">
                        <option value="">All levels</option>
                        <option value="info">Info</option>
                        <option value="warn">Warn</option>
                        <option value="error">Error</option>
                        <option value="debug">Debug</option>
                    </select>
                </div>
                <div class="admin-filter-group">
                    <label for="filter-type">Type</label>
                    <select id="filter-type">
                        <option value="">All types</option>
                        <option value="unhandled">Unhandled</option>
                        <option value="emailFailed">Email fails</option>
                        <option value="rateLimit">Rate limits</option>
                        <option value="authFailed">Auth</option>
                        <option value="originRejected">Origin</option>
                        <option value="other">Other</option>
                    </select>
                </div>
                <div class="admin-filter-group">
                    <label for="filter-endpoint">Endpoint</label>
                    <select id="filter-endpoint"><option value="">All endpoints</option></select>
                </div>
                <div class="admin-filter-group admin-filter-grow">
                    <label for="filter-message">Message</label>
                    <input type="text" id="filter-message" placeholder="Search message...">
                </div>
            </div>
            <div class="admin-filter-row">
                <div class="admin-filter-group">
                    <label for="filter-from">From</label>
                    <input type="datetime-local" id="filter-from">
                </div>
                <div class="admin-filter-group">
                    <label for="filter-to">To</label>
                    <input type="datetime-local" id="filter-to">
                </div>
                <div class="admin-filter-group admin-filter-action">
                    <span aria-hidden="true"></span>
                    <button id="filter-search" class="admin-btn admin-btn-inline">Search</button>
                </div>
            </div>
        </div>`;
    applyInitialValues(initial);
    const search = () => {
        currentPage = 1;
        onSearchFn();
    };
    addEventListener('#filter-level', 'change', search);
    addEventListener('#filter-type', 'change', search);
    addEventListener('#filter-endpoint', 'change', search);
    addEventListener('#filter-search', 'click', search);
}

export function populateEndpoints(endpoints) {
    const select = selectElement('#filter-endpoint');
    if (!select) return;
    const current = select.value;
    select.innerHTML = '<option value="">All endpoints</option>' +
        [...endpoints].sort().map(ep =>
            `<option value="${ep}"${ep === current ? ' selected' : ''}>${ep}</option>`
        ).join('');
}

export function getFilterValues() {
    const fromRaw = selectElement('#filter-from')?.value;
    const toRaw = selectElement('#filter-to')?.value;
    return {
        level: selectElement('#filter-level')?.value || '',
        type: selectElement('#filter-type')?.value || '',
        endpoint: selectElement('#filter-endpoint')?.value || '',
        message: selectElement('#filter-message')?.value || '',
        from: fromRaw ? new Date(fromRaw).toISOString() : '',
        to: toRaw ? new Date(toRaw).toISOString() : '',
        page: currentPage,
    };
}

export function setPage(page) {
    currentPage = page;
}
