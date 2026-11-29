import Navigo from 'navigo';
import Alpine from 'alpinejs';

let router;

/**
 * Minimal placeholder shown while a screen module is being dynamically
 * imported. Plain DOM (no innerHTML) — content is a static literal so
 * there's no XSS surface, but the safer construction keeps the security
 * hook happy and documents intent.
 */
function buildLoadingPlaceholder() {
  const div = document.createElement('div');
  div.style.cssText =
    'padding: 64px 24px; text-align: center; color: var(--color-text-muted); ' +
    "font-family: 'JetBrains Mono', monospace; font-size: 11px; " +
    'text-transform: uppercase; letter-spacing: 0.15em;';
  div.textContent = 'LOADING…';
  return div;
}

/**
 * Route-to-screen ID mapping. Exported for testing.
 */
export const ROUTE_MAP = {
  '/': 'epic-experiment',
  '/epic-experiment': 'epic-experiment',
  '/treasure-cruise': 'treasure-cruise',
  '/thousand-year-storm': 'thousand-year-storm',
  '/preordain': 'preordain',
  '/vandalblast': 'vandalblast',
  '/scan': 'scan',
};

/**
 * Screen loaders -- lazy import for each screen module.
 */
const screenLoaders = {
  '/': () => import('./screens/epic-experiment.js'),
  '/epic-experiment': () => import('./screens/epic-experiment.js'),
  '/treasure-cruise': () => import('./screens/treasure-cruise.js'),
  '/thousand-year-storm': () => import('./screens/thousand-year.js'),
  '/preordain': () => import('./screens/preordain.js'),
  '/vandalblast': () => import('./screens/vandalblast.js'),
  '/scan': () => import('./screens/scan.js'),
};

/**
 * Initialise Navigo hash router with all screen routes.
 * Must be called after Alpine.start() and initAppStore().
 * @returns {Navigo} The router instance
 */
export function initRouter() {
  router = new Navigo('/', { hash: true });

  // Expose router globally for sidebar navigation
  window.__counterflux_router = router;

  // Phase 10 D-06, D-11: /auth-callback route MUST register BEFORE screen routes
  // and BEFORE notFound(). Navigo matches in registration order; registering
  // this first prevents the fall-through to notFound() when Supabase redirects
  // users back with /#/auth-callback?code=<pkce>. The handler dynamically
  // imports the overlay component (shipped by Plan 3) so this file stays
  // compiler-happy even before that component exists.
  router.on('/auth-callback', async () => {
    try {
      const overlayModule = await import('./components/auth-callback-overlay.js');
      if (typeof overlayModule.handleAuthCallback === 'function') {
        await overlayModule.handleAuthCallback(window.location.href);
      }
    } catch (err) {
      console.error('[Counterflux] auth callback overlay failed:', err);
      // Fallback — land on dashboard so the user isn't stuck on a blank hash.
      router.navigate('/');
    }
  });

  Object.entries(screenLoaders).forEach(([path, loader]) => {
    router.on(path, async () => {
      const screenId = ROUTE_MAP[path];
      Alpine.store('app').currentScreen = screenId;

      const container = document.getElementById('main-content');
      if (!container) return;

      // 260517-ssr: clear the previous screen's DOM BEFORE awaiting the
      // module import. Otherwise the URL + nav highlight flip to the new
      // screen while the old screen's content keeps rendering until the
      // dynamic import resolves — e.g. navigating from Thousand-Year Storm
      // to Preordain showed the deck builder under a /#/preordain URL
      // until the preordain bundle finished loading. Clearing eagerly +
      // rendering a minimal placeholder removes the stale-content window.
      if (typeof container._cleanup === 'function') {
        container._cleanup();
        container._cleanup = null;
      }
      // Token-guard concurrent navigations so a slow loader doesn't paint
      // its content into a container the user has already navigated past.
      const navToken = (container._navToken || 0) + 1;
      container._navToken = navToken;
      container.replaceChildren(buildLoadingPlaceholder());

      const module = await loader();
      if (container._navToken !== navToken) return;
      container.replaceChildren();
      module.mount(container);
      window.scrollTo(0, 0);
    });
  });

  router.notFound(() => router.navigate('/'));
  router.resolve();

  return router;
}

export { router };
