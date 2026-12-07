import {describe, it, expect} from 'vitest';
import {readFileSync} from 'node:fs';

const head = new DOMParser().parseFromString(readFileSync('pages/admin/index.html', 'utf8'), 'text/html').head;
const manifest = JSON.parse(readFileSync('public/admin.webmanifest', 'utf8'));

describe('admin home screen app', () => {
  it('links its own manifest so the installed app opens the admin portal', () => {
    expect(head.querySelector('link[rel="manifest"]').getAttribute('href')).toBe('/admin.webmanifest');
  });

  it('scopes the manifest to the admin portal', () => {
    expect(manifest).toMatchObject({id: '/admin', start_url: '/admin', scope: '/admin', display: 'standalone'});
  });

  it('uses icons that exist', () => {
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const {src} of manifest.icons) {
      expect(() => readFileSync(`public${src}`)).not.toThrow();
    }
  });

  it('supplies the iOS home screen icon and title', () => {
    expect(head.querySelector('link[rel="apple-touch-icon"]').getAttribute('href')).toBe('/apple-touch-icon.png');
    expect(head.querySelector('meta[name="apple-mobile-web-app-title"]').content).toBe(manifest.short_name);
    expect(head.querySelector('meta[name="theme-color"]').content).toBe(manifest.theme_color);
  });
});
