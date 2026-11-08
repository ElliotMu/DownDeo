import { defineManifest } from '@crxjs/vite-plugin';

export default defineManifest({
  manifest_version: 3,
  name: 'Video Grabber',
  version: '0.1.0',
  description: 'Détecte les vidéos lues dans l’onglet et permet de les télécharger.',
  permissions: ['webRequest', 'downloads', 'activeTab', 'storage'],
  host_permissions: ['<all_urls>'],
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  content_scripts: [{ matches: ['<all_urls>'], js: ['src/content/index.ts'], run_at: 'document_idle' }],
  action: { default_popup: 'src/popup/popup.html' },
});
