import {describe, expect, it} from 'vitest';
import {render} from '../../../netlify/shared/emails/errorAlert.mjs';

describe('errorAlert', () => {
    describe('render', () => {
        const params = {
            endpoint: 'POST /api/exchange',
            timestamp: '2026-03-16T12:00:00.000Z',
            stackTrace: 'Error: something broke\n    at handler (api.mjs:10)',
        };

        it('renders error heading', () => {
            const html = render(params);
            expect(html).toContain('Server Error in Gift Exchange Generator');
        });

        it('renders endpoint and timestamp', () => {
            const html = render(params);
            expect(html).toContain('POST /api/exchange');
            expect(html).toContain('2026-03-16T12:00:00.000Z');
        });

        it('renders stack trace in pre block', () => {
            const html = render(params);
            expect(html).toContain('<pre');
            expect(html).toContain('something broke');
        });

        it('uses monospace font family', () => {
            const html = render(params);
            expect(html).toContain('font-family: monospace');
        });

        it('does not include shared layout footer', () => {
            const html = render(params);
            expect(html).not.toContain('Happy gift giving!');
        });
    });

    describe('request context', () => {
        const base = {endpoint: 'POST /api/exchange', timestamp: '2026-03-16T12:00:00.000Z', stackTrace: 'Error: broke'};

        it('renders every identifying detail', () => {
            const html = render({...base, requestId: 'req-1', ip: '1.2.3.4', userAgent: 'TestBrowser', userId: 'user-1', query: {exchangeId: 'ex-1'}, body: {houses: ['h-1']}});
            for (const value of ['req-1', '1.2.3.4', 'TestBrowser', 'user-1', 'ex-1', 'h-1']) {
                expect(html).toContain(value);
            }
        });

        it('says nothing was saved when the handler never started', () => {
            expect(render({...base, handlerStarted: false})).toContain('nothing was saved');
        });

        it('says data may have been saved when the handler started', () => {
            expect(render({...base, handlerStarted: true})).toContain('may have been saved');
        });

        it('escapes request data', () => {
            const html = render({...base, userAgent: '<script>ua</script>', body: {name: '<script>body</script>'}});
            expect(html).not.toContain('<script>');
        });

        it('omits details that were not provided', () => {
            const html = render(base);
            expect(html).not.toContain('undefined');
            expect(html).not.toContain('Request body');
            expect(html).not.toContain('Handler');
        });
    });

    describe('getData', () => {
        it('returns hardcoded sample data', async () => {
            const {getData} = await import('../../../netlify/shared/emails/errorAlert.mjs');
            const data = await getData();

            expect(data.endpoint).toBeDefined();
            expect(data.timestamp).toBeDefined();
            expect(data.stackTrace).toBeDefined();
        });
    });
});
