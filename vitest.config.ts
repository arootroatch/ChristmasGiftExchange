import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['spec/shared/mongoSetup.js'],
    coverage: {
      provider: 'v8',
      include: ['src/**', 'netlify/**'],
    },
    projects: [
      {
        test: {
          name: 'frontend',
          environment: 'jsdom',
          setupFiles: ['spec/shared/setupTests.js'],
          include: [
            'spec/exchange/**/*.spec.js',
            'spec/authGate.spec.js',
            'spec/BmcButton.spec.js', 'spec/CookieBanner.spec.js', 'spec/Navbar.spec.js', 'spec/ViewAsBanner.spec.js', 'spec/AnnouncementBanner.spec.js',
            'spec/modalFocus.spec.js',
            'spec/session.spec.js',
            'spec/Snackbar.spec.js',
            'spec/utils.spec.js',
            'spec/UserBadge.spec.js',
            'spec/vitePageRoutes.spec.js',
            'spec/vitePrerenderPlugin.spec.js',
          ],
        },
      },
      {
        test: {
          name: 'frontend-pages',
          environment: 'jsdom',
          include: [
            'spec/wishlistEdit/**/*.spec.js',
            'spec/dashboard/**/*.spec.js',
            'spec/admin/**/*.spec.js',
            'spec/draw/**/*.spec.js',
            'spec/wishlistView.spec.js',
            'spec/reuse.spec.js',
            'spec/seo.spec.js',
          ],
        },
      },
      {
        test: {
          name: 'backend',
          environment: 'node',
          setupFiles: ['spec/shared/silenceConsole.js'],
          include: [
            'spec/netlify-functions/**/*.spec.js',
            'spec/integration/**/*.spec.js',
            'spec/dev/**/*.spec.js',
          ],
        },
      },
    ],
  },
});
