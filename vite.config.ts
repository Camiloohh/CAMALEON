import { randomUUID } from 'node:crypto';
import { siteHtml } from './scripts/siteHtml.ts';
import { pages } from './src/i18n/site.ts';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Navigation requests ignore Workbox fetchOptions. Revalidate even if an older
// deployment supplied a long browser cache lifetime for its HTML.
const navigationOptions = (fallbackURL: string) => ({
  precacheFallback: { fallbackURL },
  plugins: [{
    requestWillFetch: async ({ request }: { request: Request }) =>
      new Request(request, { cache: 'no-cache' }),
  }],
});

const parseHostList = (raw?: string): string[] =>
  (raw || '')
    .split(',')
    .map(host => host.trim())
    .filter(Boolean);

export default defineConfig(() => {
  const version = process.env.VERCEL_GIT_COMMIT_SHA || randomUUID();
  const appUrlHosts = (() => {
    try {
      return process.env.APP_URL ? [new URL(process.env.APP_URL).hostname] : [];
    } catch {
      return [];
    }
  })();
  const aiStudioHosts = Array.from(
    new Set([...parseHostList(process.env.NG_ALLOWED_HOSTS), ...appUrlHosts])
  );
  const isAiStudioRuntime =
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.APPLET_ID) ||
    aiStudioHosts.length > 0;
  const allowRemoteHosts = process.env.VITE_ALLOW_REMOTE_HOSTS === 'true' || isAiStudioRuntime;
  const resolvedHost = allowRemoteHosts ? '0.0.0.0' : '127.0.0.1';
  const resolvedAllowedHosts: string[] | true | undefined =
    process.env.VITE_ALLOW_REMOTE_HOSTS === 'true'
      ? true
      : isAiStudioRuntime
        ? aiStudioHosts.length > 0
          ? ['localhost', '127.0.0.1', ...aiStudioHosts]
          : true
        : undefined;

  return {
    appType: 'mpa',
    define: { 'import.meta.env.VITE_CAMALEON_BUILD': JSON.stringify(version), __CAMALEON_ICON__: JSON.stringify(readFileSync('public/icon.svg', 'utf8')) },
    plugins: [
      {
        name: 'camaleon-version',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) });
        },
      },
      siteHtml(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        manifest: {
          id: '/',
          name: 'Camaleon Studio',
          short_name: 'Camaleon',
          description: pages.es.description,
          theme_color: '#09090b',
          background_color: '#09090b',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          navigateFallback: null,
          // Workbox registers precache routes first. Keep offline HTML under
          // separate keys so a navigation always asks the current deployment.
          manifestTransforms: [async entries => ({
            manifest: entries.map(entry => entry.url.endsWith('.html')
              ? { ...entry, url: entry.url + '?offline' } : entry),
            warnings: [],
          })],
          globPatterns: ['**/*.{js,css,html,ico,svg,wasm,woff,woff2}'],
          globIgnores: ['**/ort-wasm*'],
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({ request, sameOrigin, url }) =>
                sameOrigin && request.mode === 'navigate' && /^\/(?:index\.html)?$/.test(url.pathname),
              handler: 'NetworkOnly',
              options: navigationOptions('/index.html?offline'),
            },
            {
              urlPattern: ({ request, sameOrigin, url }) =>
                sameOrigin && request.mode === 'navigate' && /^\/en(?:\/(?:index\.html)?)?$/.test(url.pathname),
              handler: 'NetworkOnly',
              options: navigationOptions('/en/index.html?offline'),
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && /\/assets\/ort-wasm-.*\.(?:wasm|mjs)$/i.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'camaleon-ort-wasm-cache-v1',
                expiration: {
                  maxEntries: 8,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    worker: {
      format: 'es' as const,
    },
    build: {
      rollupOptions: {
        input: ['index.html', 'en/index.html'],
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (id.includes('/node_modules/lucide-react/')) {
              return 'icons-vendor';
            }
            if (
              id.includes('/node_modules/jszip/') ||
              id.includes('/node_modules/pako/') ||
              id.includes('/node_modules/fflate/')
            ) {
              return 'zip-vendor';
            }
            if (id.includes('/node_modules/ag-psd/')) {
              return 'psd-vendor';
            }
            if (id.includes('/node_modules/lcms-wasm/')) {
              return 'color-vendor';
            }
            if (
              id.includes('/node_modules/@huggingface/') ||
              id.includes('/node_modules/onnxruntime-web/')
            ) {
              return 'ai-vendor';
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: resolvedHost,
      port: 3000,
      ...(resolvedAllowedHosts !== undefined ? { allowedHosts: resolvedAllowedHosts } : {}),
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      host: resolvedHost,
      port: 3000,
      ...(resolvedAllowedHosts !== undefined ? { allowedHosts: resolvedAllowedHosts } : {}),
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
    },
  };
});
