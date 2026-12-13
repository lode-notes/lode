export default {
  worker: {
    name: 'lode-docs',
    compatibilityDate: '2026-12-12',
    domains: ['docs.lodenotes.com'],
    workersDev: false,
    previewUrls: false,
    assets: {
      htmlHandling: 'force-trailing-slash',
      notFoundHandling: '404-page',
    },
  },
};
