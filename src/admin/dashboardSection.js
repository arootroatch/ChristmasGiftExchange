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
        </div>`;
}

const fmt = (n) => Number(n).toLocaleString();

function healthPanel({status, last24h, byType24h, daily}) {
    const {label, className} = STATUS[status] ?? STATUS.attention;
    return `
        <section id="dashboard-health" class="dashboard-panel dashboard-panel-wide">
            <h2>Health <span id="dashboard-status" class="dashboard-status ${className}">${label}</span></h2>
            <p class="dashboard-headline">
                <span>errors 24h: <strong>${fmt(last24h.errors)}</strong></span>
                <span>warnings 24h: <strong>${fmt(last24h.warnings)}</strong></span>
            </p>
            <p class="dashboard-detail">
                unhandled ${fmt(byType24h.unhandled)} · email fails ${fmt(byType24h.emailFailed)} ·
                rate limits ${fmt(byType24h.rateLimit)} · auth ${fmt(byType24h.authFailed)} ·
                origin ${fmt(byType24h.originRejected)} · other ${fmt(byType24h.other)}
            </p>
            <div class="dashboard-chart">
                <div class="dashboard-chart-label">Errors / warnings per day, last 30 days</div>
                ${sparkline(daily)}
            </div>
        </section>`;
}

function stat(label, value) {
    return `<div class="dashboard-stat"><span class="dashboard-stat-label">${label}</span><span class="dashboard-stat-value">${value}</span></div>`;
}

function usagePanel(id, title, {exchange, secretSanta, linkMode, newUsers}) {
    return `
        <section id="${id}" class="dashboard-panel">
            <h2>${title}</h2>
            ${stat('Emailed exchanges', fmt(exchange))}
            ${stat('Emailed Secret Santa', fmt(secretSanta))}
            ${stat('Link mode', fmt(linkMode))}
            ${stat('New participants', fmt(newUsers))}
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

const percent = (part, whole) => whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—';

function engagementPanel({totalUsers, wishlistUsers, linkDraws, linkExchanges, participants, organizers}) {
    return `
        <section id="dashboard-engagement" class="dashboard-panel dashboard-panel-wide">
            <h2>Engagement</h2>
            ${stat('Link draws', `${fmt(linkDraws.drawn)}/${fmt(linkDraws.total)} (${percent(linkDraws.drawn, linkDraws.total)})`)}
            ${stat('Stalled link exchanges', fmt(linkExchanges.stalled))}
            ${stat('Wishlists', `${percent(wishlistUsers, totalUsers)} of ${fmt(totalUsers)} participants`)}
            ${stat('Participants (all-time)', fmt(totalUsers))}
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
        healthPanel(stats.health),
        usagePanel('dashboard-today', 'Today', stats.usage.today),
        usagePanel('dashboard-month', 'This month', stats.usage.thisMonth),
        trendPanel(stats.usage.daily),
        engagementPanel(stats.engagement),
    ].join('');
}

export function render(container) {
    container.innerHTML = dashboardLayout();
    selectElement('#dashboard-refresh').addEventListener('click', loadStats);
    loadStats();
}
