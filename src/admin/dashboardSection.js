import * as snackbar from '../Snackbar.js';
import {selectElement} from '../utils.js';
import {sparkline, stackedBars} from './charts.js';

const STATUS = {
    ok: {label: 'OK', className: 'status-ok'},
    attention: {label: 'Attention', className: 'status-attention'},
};

function dashboardLayout() {
    return `
        <header class="admin-header">
            <h1>Dashboard</h1>
            <span class="admin-header-badge">Admin</span>
            <button id="dashboard-refresh" class="admin-btn admin-btn-inline dashboard-refresh">Refresh</button>
        </header>
        <div class="admin-main">
            <div id="dashboard-content" class="admin-empty">Loading…</div>
            <div id="dashboard-tooltip" class="dashboard-tooltip" role="tooltip" hidden></div>
        </div>`;
}

function attachTooltip(content, tooltip) {
    const place = (event) => {
        const openLeft = event.clientX > window.innerWidth / 2;
        tooltip.style.left = openLeft ? 'auto' : `${event.clientX + 12}px`;
        tooltip.style.right = openLeft ? `${window.innerWidth - event.clientX + 12}px` : 'auto';
        tooltip.style.top = `${event.clientY + 12}px`;
    };
    content.addEventListener('mouseover', (event) => {
        const target = event.target.closest?.('[data-tip]');
        if (!target) return;
        tooltip.textContent = target.dataset.tip;
        tooltip.hidden = false;
        place(event);
    });
    content.addEventListener('mousemove', (event) => {
        if (!tooltip.hidden) place(event);
    });
    content.addEventListener('mouseout', (event) => {
        if (!event.relatedTarget?.closest?.('[data-tip]')) tooltip.hidden = true;
    });
}

const fmt = (n) => Number(n).toLocaleString();

const DAY_MS = 24 * 60 * 60 * 1000;
const LOG_TYPES = [
    ['unhandled', 'unhandled'],
    ['emailFailed', 'email fails'],
    ['rateLimit', 'rate limits'],
    ['authFailed', 'auth'],
    ['originRejected', 'origin'],
    ['other', 'other'],
];
const logsHref = (params) => `/admin/logs?${new URLSearchParams(params).toString().replaceAll('&', '&amp;')}`;

function dayLogsHref({date}) {
    const start = new Date(`${date}T00:00`);
    const end = new Date(start);
    end.setDate(start.getDate() + 1);
    return `/admin/logs?${new URLSearchParams({level: 'error', from: start.toISOString(), to: end.toISOString()})}`;
}

function healthPanel({status, last24h, byType24h, daily}, generatedAt) {
    const {label, className} = STATUS[status] ?? STATUS.attention;
    const from = new Date(new Date(generatedAt).getTime() - DAY_MS).toISOString();
    return `
        <section id="dashboard-health" class="dashboard-panel dashboard-panel-wide">
            <h2>Health <span id="dashboard-status" class="dashboard-status ${className}">${label}</span></h2>
            <p class="dashboard-headline">
                <a id="dashboard-errors-link" href="${logsHref({level: 'error', from})}">errors 24h: <strong>${fmt(last24h.errors)}</strong></a>
                <a id="dashboard-warnings-link" href="${logsHref({level: 'warn', from})}">warnings 24h: <strong>${fmt(last24h.warnings)}</strong></a>
            </p>
            <p class="dashboard-detail">
                ${LOG_TYPES.map(([type, name]) =>
        `<a id="dashboard-type-${type}" href="${logsHref({type, from})}">${name} ${fmt(byType24h[type])}</a>`).join(' · ')}
            </p>
            <div class="dashboard-chart">
                <div class="dashboard-chart-label">Errors / warnings per day, last 30 days</div>
                ${sparkline(daily, {href: dayLogsHref})}
            </div>
        </section>`;
}

function stat(label, value) {
    return `<div class="dashboard-stat"><span class="dashboard-stat-label">${label}</span><span class="dashboard-stat-value">${value}</span></div>`;
}

const percent = (part, whole) => whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—';

const USAGE_ROWS = [
    ['Emailed exchanges', 'exchange'],
    ['Emailed Secret Santa', 'secretSanta'],
    ['Link mode', 'linkMode'],
    ['New participants', 'newUsers'],
];

function usagePanel({today, thisMonth, ytd, allTime}, linkDraws) {
    const periods = [today, thisMonth, ytd, allTime];
    const row = (label, cells) => `<tr><th scope="row">${label}</th>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
    const drawn = `${fmt(linkDraws.drawn)}/${fmt(linkDraws.total)} (${percent(linkDraws.drawn, linkDraws.total)})`;
    return `
        <section id="dashboard-usage" class="dashboard-panel dashboard-panel-wide">
            <h2>Usage</h2>
            <table class="dashboard-table">
                <thead><tr><th></th><th>Today</th><th>This month</th><th>YTD</th><th>All time</th></tr></thead>
                <tbody>
                    ${USAGE_ROWS.map(([label, key]) => row(label, periods.map(p => fmt(p[key])))).join('')}
                    ${row('Link names drawn', ['—', '—', '—', drawn])}
                </tbody>
            </table>
        </section>`;
}

function trendPanel(daily) {
    return `
        <section id="dashboard-trend" class="dashboard-panel dashboard-panel-wide">
            <h2>Exchanges per day, last 60 days</h2>
            <div class="dashboard-legend">
                <span class="legend-exchange">Emailed exchanges</span>
                <span class="legend-secretSanta">Emailed Secret Santa</span>
                <span class="legend-linkMode">Link mode</span>
            </div>
            <div class="dashboard-chart">${stackedBars(daily)}</div>
        </section>`;
}

function engagementPanel({totalUsers, wishlistUsers, linkExchanges, participants, organizers}) {
    return `
        <section id="dashboard-engagement" class="dashboard-panel dashboard-panel-wide">
            <h2>Engagement</h2>
            ${stat('Stalled link exchanges', fmt(linkExchanges.stalled))}
            ${stat('Wishlists', `${percent(wishlistUsers, totalUsers)} of ${fmt(totalUsers)} participants`)}
            ${stat('Participants this month', fmt(participants.total))}
            ${stat('Avg group size', fmt(participants.avgGroupSize))}
            ${stat('Exchanges this month', `${fmt(organizers.withAccount)} by signed-in organizers · ${fmt(organizers.anonymous)} anonymous`)}
            ${stat('Repeat organizers this month', fmt(organizers.repeat))}
        </section>`;
}

function statsUrl() {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return `/.netlify/functions/api-admin-stats-get?tz=${encodeURIComponent(tz)}`;
}

const LOAD_ERROR = 'Failed to load dashboard';

function showLoadError(target) {
    target.className = 'admin-empty';
    target.textContent = LOAD_ERROR;
    snackbar.showError(LOAD_ERROR);
}

async function fetchStats() {
    try {
        const res = await fetch(statsUrl());
        return res.ok ? await res.json() : null;
    } catch {
        return null;
    }
}

async function loadStats() {
    const stats = await fetchStats();
    const target = selectElement('#dashboard-content');
    if (!stats) {
        showLoadError(target);
        return;
    }
    target.className = 'dashboard-grid';
    target.innerHTML = [
        healthPanel(stats.health, stats.generatedAt),
        usagePanel(stats.usage, stats.engagement.linkDraws),
        trendPanel(stats.usage.daily),
        engagementPanel(stats.engagement),
    ].join('');
}

export function render(container) {
    container.innerHTML = dashboardLayout();
    selectElement('#dashboard-refresh').addEventListener('click', loadStats);
    attachTooltip(selectElement('#dashboard-content'), selectElement('#dashboard-tooltip'));
    loadStats();
}
