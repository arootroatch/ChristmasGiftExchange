import {beforeEach, describe, expect, it, vi} from 'vitest';
import {renderFilters, getFilterValues, populateEndpoints} from '../../src/admin/logFilters.js';

describe('logFilters', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="filters-container"></div>';
    });

    it('renders endpoint as a select element', () => {
        renderFilters(document.getElementById('filters-container'), vi.fn());
        expect(document.getElementById('filter-endpoint').tagName).toBe('SELECT');
    });

    it('auto-searches when level select changes', () => {
        const onSearch = vi.fn();
        renderFilters(document.getElementById('filters-container'), onSearch);
        const select = document.getElementById('filter-level');
        select.value = 'error';
        select.dispatchEvent(new Event('change'));
        expect(onSearch).toHaveBeenCalledTimes(1);
    });

    it('populateEndpoints fills select with sorted options plus All option', () => {
        renderFilters(document.getElementById('filters-container'), vi.fn());
        populateEndpoints(['POST /api/auth', 'GET /api/user']);
        const select = document.getElementById('filter-endpoint');
        const values = Array.from(select.options).map(o => o.value);
        expect(values).toEqual(['', 'GET /api/user', 'POST /api/auth']);
    });

    it('populateEndpoints preserves current selection', () => {
        renderFilters(document.getElementById('filters-container'), vi.fn());
        populateEndpoints(['GET /api/user', 'POST /api/auth']);
        document.getElementById('filter-endpoint').value = 'GET /api/user';
        populateEndpoints(['GET /api/user', 'POST /api/auth', 'DELETE /api/user']);
        expect(document.getElementById('filter-endpoint').value).toBe('GET /api/user');
    });

    it('getFilterValues reads endpoint select value', () => {
        renderFilters(document.getElementById('filters-container'), vi.fn());
        populateEndpoints(['GET /api/user']);
        document.getElementById('filter-endpoint').value = 'GET /api/user';
        expect(getFilterValues().endpoint).toBe('GET /api/user');
    });

    it('renders message text input', () => {
        renderFilters(document.getElementById('filters-container'), vi.fn());
        expect(document.getElementById('filter-message')).not.toBeNull();
    });

    it('getFilterValues reads message text input value', () => {
        renderFilters(document.getElementById('filters-container'), vi.fn());
        document.getElementById('filter-message').value = 'Exchange created';
        expect(getFilterValues().message).toBe('Exchange created');
    });

    it('getFilterValues reads the log type select', () => {
        renderFilters(document.getElementById('filters-container'), vi.fn());
        const select = document.getElementById('filter-type');
        expect(Array.from(select.options).map(o => o.value)).toEqual(['', 'unhandled', 'emailFailed', 'rateLimit', 'authFailed', 'originRejected', 'other']);
        select.value = 'rateLimit';
        expect(getFilterValues().type).toBe('rateLimit');
    });

    it('prefills filters from initial values', () => {
        const initial = {level: 'error', type: 'authFailed', message: 'login', from: '2026-12-05T06:00:00.000Z', to: '2026-12-06T06:00:00.000Z'};
        renderFilters(document.getElementById('filters-container'), vi.fn(), initial);
        expect(getFilterValues()).toMatchObject(initial);
    });

    it('auto-searches when the type select changes', () => {
        const onSearch = vi.fn();
        renderFilters(document.getElementById('filters-container'), onSearch);
        document.getElementById('filter-type').dispatchEvent(new Event('change'));
        expect(onSearch).toHaveBeenCalledTimes(1);
    });
});
