import { defineManifest } from '@crxjs/vite-plugin';

const icons = {
  16: 'src/icons/icon-16.png',
  32: 'src/icons/icon-32.png',
  48: 'src/icons/icon-48.png',
  128: 'src/icons/icon-128.png',
};

export default defineManifest({
  manifest_version: 3,
  name: 'Video Grabber',
  version: '0.1.0',
  description: 'Détecte les vidéos lues dans l’onglet et permet de les télécharger.',
  icons,
  // offscreen : DOM et workers (métadonnées, ffmpeg.wasm) absents du service worker.
  // declarativeNetRequestWithHostAccess : renvoyer le Referer de la page aux serveurs qui l'exigent.
  // scripting : réinjecter le content script dans les onglets ouverts avant un rechargement.
  permissions: [
    'scripting',
    'webRequest',
    'downloads',
    'activeTab',
    'storage',
    'offscreen',
    'declarativeNetRequestWithHostAccess',
  ],
  host_permissions: ['<all_urls>'],
  // 'wasm-unsafe-eval' : nécessaire pour exécuter ffmpeg.wasm (embarqué, aucun code distant).
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
  },
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  content_scripts: [
    { matches: ['<all_urls>'], js: ['src/content/index.ts'], run_at: 'document_idle' },
  ],
  action: { default_popup: 'src/popup/popup.html', default_icon: icons },
});
