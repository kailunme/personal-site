import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Needed for canonical/hreflang URLs and the sitemap.
  site: 'https://kailun.me',
  integrations: [
    react(),
    sitemap({
      i18n: { defaultLocale: 'en', locales: { en: 'en', zh: 'zh-CN', ja: 'ja' } },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
