import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// See https://wxt.dev/api/config.html

/** Public key for development builds only; see `manifest` below. Not a secret. */
const DEVELOPMENT_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA0ZjJnSxowcSjVL0Flh4L3xpROX7EgYYlE6zuZUgMkvHKjmwG9D51SNssrE6Gdln8OS9d4d0Pmb7vekDQalJR8aCZySJnAIbcPrU5ltmBoZlKKlZkRUI/rIfL2mYphn0Fkgr+ShBzSXAqHcwSw+Xgl6dh5qZ4DnS4Vg/d0KtdDMyr4QP4v+i9lHjaDwkTfGK79GwIOLlsoaQRO3LwI6LYyXCmd+ls1wyeyU2woxid7nNBY5AKJWZDign4+VKiaJR+W00Eqju1gmDs4znLLjlVe+j6oBc819W8XDa24hGrL1rLDuT89fYecB1O3Blr7tskgiMpTwAjj3NCDrXSuZNHCwIDAQAB';
export default defineConfig({
  modules: ['@wxt-dev/module-react'],

  manifest: ({ mode }) => ({
    // Development builds only: a fixed public key gives the unpacked extension a stable ID
    // (chrome-extension://chlfgppaffnmojfjkdaidgoicejmfhmi) that the local backend can allow.
    // Release builds never include it, so the Chrome Web Store ID is unchanged.
    ...(mode === 'development' ? { key: DEVELOPMENT_KEY } : {}),
    name: 'LinkShelf',
    description: 'Park tabs, organize useful links, and return to them at the right time.',
    version: '1.0.0',
    // contextMenus adds the right-click menu; Chrome shows no permission warning for it.
    permissions: ['storage', 'alarms', 'notifications', 'tabs', 'bookmarks', 'contextMenus'],
    // Asked for only when the person turns on tab groups in Settings; never needed to install or update.
    optional_permissions: ['tabGroups'],
    omnibox: { keyword: 'ls' },
    // Chrome allows four suggested shortcuts; the others wait for the person to choose keys.
    // It silently refuses keys it uses itself: Alt+Shift with A, B, C, I, N, P, R, T, W, X or Z on Windows.
    commands: {
      'park-current-tab': {
        suggested_key: {
          default: 'Alt+Shift+S',
          mac: 'Command+Shift+P',
        },
        description: 'Park the current tab in the default project',
      },
      'toggle-side-panel': {
        suggested_key: { default: 'Alt+Shift+L' },
        description: 'Open or close LinkShelf',
      },
      'open-search': {
        suggested_key: { default: 'Alt+Shift+F' },
        description: 'Open LinkShelf search',
      },
      'open-today': {
        suggested_key: { default: 'Alt+Shift+D' },
        description: 'Open LinkShelf Today',
      },
      'park-window': { description: 'Park all tabs in this window' },
      'park-other-tabs': { description: 'Park all tabs except this one' },
      'park-left-tabs': { description: 'Park tabs to the left' },
      'park-right-tabs': { description: 'Park tabs to the right' },
      'park-all-windows': { description: 'Park all tabs in all windows' },
      'open-manager': { description: 'Open the LinkShelf Manager' },
    },
  }),

  vite: () => ({
    plugins: [tailwindcss()],
  }),
});
