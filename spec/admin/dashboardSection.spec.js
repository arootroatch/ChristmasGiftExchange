import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import * as snackbar from '../../src/Snackbar.js';
import {render} from '../../src/admin/dashboardSection.js';
import {shouldDisplayErrorSnackbar} from '../shared/specHelper.js';

const json = (body, ok = true, status = 200) => ({ok, status, json: async () => body});
const daily = (n, row) => Array.from({length: n}, (_, i) => ({date: new Date(Date.UTC(2026, 9, 8 + i)).toISOString().slice(0, 10), ...row}));

function stats({health = {}, usage = {}, engagement = {}} = {}) {
  return {
    generatedAt: '2026-12-06T18:00:00.000Z',
    timezone: 'UTC',
    health: {
      status: 'ok',
      last24h: {errors: 0, warnings: 3},
      byType24h: {unhandled: 0, emailFailed: 0, rateLimit: 2, authFailed: 1, originRejected: 0, other: 0},
      daily: daily(30, {errors: 0, warnings: 0}),
      ...health,
    },
    usage: {
      today: {exchange: 4, secretSanta: 7, linkMode: 3, newUsers: 9},
      thisMonth: {exchange: 61, secretSanta: 88, linkMode: 40, newUsers: 132},
      ytd: {exchange: 812, secretSanta: 960, linkMode: 301, newUsers: 4100},
      allTime: {exchange: 2140, secretSanta: 3005, linkMode: 301, newUsers: 12030},
      daily: daily(60, {exchange: 0, secretSanta: 0, linkMode: 0}),
      ...usage,
    },
    engagement: {
      totalUsers: 1203,
      wishlistUsers: 493,
      linkDraws: {drawn: 412, total: 530},
      linkExchanges: {total: 50, fullyDrawn: 40, stalled: 6},
      participants: {total: 980, avgGroupSize: 7.2},
      organizers: {withAccount: 120, anonymous: 30, repeat: 18},
      ...engagement,
    },
  };
}

describe('dashboardSection', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="section-dashboard"></div>';
    snackbar.init();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const container = () => document.getElementById('section-dashboard');
  const stubStats = (...responses) => {
    const fetchMock = vi.fn();
    responses.forEach(r => fetchMock.mockResolvedValueOnce(r));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('requests stats in the browser timezone', async () => {
    const fetchMock = stubStats(json(stats()));
    render(container());
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`/.netlify/functions/api-admin-stats-get?tz=${encodeURIComponent(tz)}`));
  });

  const renderWith = async (body) => {
    stubStats(json(body));
    render(container());
    await vi.waitFor(() => expect(container().querySelector('#dashboard-status')).not.toBeNull());
  };

  it('shows an OK status badge', async () => {
    await renderWith(stats());
    const badge = container().querySelector('#dashboard-status');
    expect(badge.textContent).toBe('OK');
    expect(badge.classList.contains('status-ok')).toBe(true);
  });

  it('shows an Attention status badge', async () => {
    await renderWith(stats({health: {status: 'attention'}}));
    const badge = container().querySelector('#dashboard-status');
    expect(badge.textContent).toBe('Attention');
    expect(badge.classList.contains('status-attention')).toBe(true);
  });

  it('shows 24h health counts by type with a sparkline', async () => {
    await renderWith(stats({health: {
      last24h: {errors: 2, warnings: 5},
      byType24h: {unhandled: 1, emailFailed: 1, rateLimit: 3, authFailed: 2, originRejected: 4, other: 0},
    }}));
    const health = container().querySelector('#dashboard-health').textContent.replace(/\s+/g, ' ');
    expect(health).toContain('errors 24h: 2');
    expect(health).toContain('warnings 24h: 5');
    expect(health).toContain('unhandled 1');
    expect(health).toContain('email fails 1');
    expect(health).toContain('rate limits 3');
    expect(health).toContain('auth 2');
    expect(health).toContain('origin 4');
    expect(container().querySelector('#dashboard-health svg.chart-sparkline')).not.toBeNull();
  });

  const logsLink = (selector) => {
    const url = new URL(container().querySelector(selector).getAttribute('href'), 'http://x');
    return {path: url.pathname, ...Object.fromEntries(url.searchParams)};
  };
  const DAY_BEFORE_GENERATED = '2026-12-05T18:00:00.000Z';

  it('links the 24h error and warning counts to the matching logs', async () => {
    await renderWith(stats());
    expect(logsLink('#dashboard-errors-link')).toEqual({path: '/admin/logs', level: 'error', from: DAY_BEFORE_GENERATED});
    expect(logsLink('#dashboard-warnings-link')).toEqual({path: '/admin/logs', level: 'warn', from: DAY_BEFORE_GENERATED});
  });

  it('links each health chart bar to that day\'s error logs in local time', async () => {
    await renderWith(stats());
    const links = container().querySelectorAll('#dashboard-health svg a');
    expect(links).toHaveLength(30);
    const lastDay = new URL(links[29].getAttribute('href'), 'http://x');
    expect(lastDay.pathname).toBe('/admin/logs');
    expect(Object.fromEntries(lastDay.searchParams)).toEqual({
      level: 'error',
      from: new Date('2026-11-06T00:00').toISOString(),
      to: new Date('2026-11-07T00:00').toISOString(),
    });
  });

  it('links each 24h log type count to that type\'s logs', async () => {
    await renderWith(stats());
    const types = ['unhandled', 'emailFailed', 'rateLimit', 'authFailed', 'originRejected', 'other'];
    for (const type of types) {
      expect(logsLink(`#dashboard-type-${type}`)).toEqual({path: '/admin/logs', type, from: DAY_BEFORE_GENERATED});
    }
  });

  const rowValue = (panel, label) => {
    const row = [...container().querySelectorAll(`${panel} .dashboard-stat`)].find(r => r.querySelector('.dashboard-stat-label').textContent === label);
    return row?.querySelector('.dashboard-stat-value').textContent;
  };

  const usageTable = () => {
    const table = container().querySelector('#dashboard-usage table');
    return [...table.querySelectorAll('tr')].map(tr => [...tr.children].map(cell => cell.textContent.trim()));
  };

  it('shows usage for today, this month, year to date and all time in one table', async () => {
    await renderWith(stats());
    expect(usageTable()).toEqual([
      ['', 'Today', 'This month', 'YTD', 'All time'],
      ['Emailed exchanges', '4', '61', '812', '2,140'],
      ['Emailed Secret Santa', '7', '88', '960', '3,005'],
      ['Link mode', '3', '40', '301', '301'],
      ['New participants', '9', '132', '4,100', '12,030'],
      ['Link names drawn', '—', '—', '—', '412/530 (78%)'],
    ]);
  });

  it('shows the 60-day exchange trend', async () => {
    await renderWith(stats());
    expect(container().querySelectorAll('#dashboard-trend svg.chart-stacked g')).toHaveLength(60);
  });

  it('shows a tooltip with the day\'s numbers when hovering a bar', async () => {
    await renderWith(stats());
    const bar = container().querySelectorAll('#dashboard-trend svg g')[59];
    bar.dispatchEvent(new MouseEvent('mouseover', {bubbles: true, clientX: 10, clientY: 10}));
    const tooltip = container().querySelector('#dashboard-tooltip');
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toBe(bar.dataset.tip);
    bar.dispatchEvent(new MouseEvent('mouseout', {bubbles: true}));
    expect(tooltip.hidden).toBe(true);
  });

  it('opens the tooltip leftward when hovering the right half of the window', async () => {
    await renderWith(stats());
    const bar = container().querySelectorAll('#dashboard-trend svg g')[59];
    bar.dispatchEvent(new MouseEvent('mouseover', {bubbles: true, clientX: window.innerWidth - 20, clientY: 10}));
    const tooltip = container().querySelector('#dashboard-tooltip');
    expect(tooltip.style.right).toBe('32px');
    expect(tooltip.style.left).toBe('auto');
  });

  it('shows engagement figures', async () => {
    await renderWith(stats());
    expect(rowValue('#dashboard-engagement', 'Link draws')).toBeUndefined();
    expect(rowValue('#dashboard-engagement', 'Participants (all-time)')).toBeUndefined();
    expect(rowValue('#dashboard-engagement', 'Stalled link exchanges')).toBe('6');
    expect(rowValue('#dashboard-engagement', 'Wishlists')).toBe('41% of 1,203 participants');
    expect(rowValue('#dashboard-engagement', 'Participants this month')).toBe('980');
    expect(rowValue('#dashboard-engagement', 'Avg group size')).toBe('7.2');
    expect(rowValue('#dashboard-engagement', 'Exchanges this month')).toBe('120 by signed-in organizers · 30 anonymous');
    expect(rowValue('#dashboard-engagement', 'Repeat organizers this month')).toBe('18');
  });

  it('shows a dash instead of a percentage when there is nothing to divide', async () => {
    await renderWith(stats({engagement: {totalUsers: 0, wishlistUsers: 0, linkDraws: {drawn: 0, total: 0}}}));
    expect(usageTable().at(-1).at(-1)).toBe('0/0 (—)');
    expect(rowValue('#dashboard-engagement', 'Wishlists')).toBe('— of 0 participants');
  });

  it('shows an error when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    render(container());
    await vi.waitFor(() => expect(container().querySelector('#dashboard-content').textContent).toContain('Failed to load dashboard'));
    shouldDisplayErrorSnackbar('Failed to load dashboard');
  });

  it('shows an error when the server responds with an error', async () => {
    stubStats(json({error: 'boom'}, false, 500));
    render(container());
    await vi.waitFor(() => expect(container().querySelector('#dashboard-content').textContent).toContain('Failed to load dashboard'));
    shouldDisplayErrorSnackbar('Failed to load dashboard');
  });

  it('reloads stats when Refresh is clicked', async () => {
    const fresh = stats({usage: {today: {exchange: 99, secretSanta: 0, linkMode: 0, newUsers: 0}}});
    const fetchMock = stubStats(json(stats()), json(fresh));
    render(container());
    const todayExchanges = () => container().querySelector('#dashboard-usage tbody tr td')?.textContent;
    await vi.waitFor(() => expect(todayExchanges()).toBe('4'));
    container().querySelector('#dashboard-refresh').click();
    await vi.waitFor(() => expect(todayExchanges()).toBe('99'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
