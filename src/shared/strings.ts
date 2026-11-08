/** Textes de l'interface, centralisés pour une future traduction via chrome.i18n. */
export const STRINGS = {
  empty: 'Aucune vidéo détectée. Lancez la lecture d’une vidéo, puis rouvrez cette fenêtre.',
  loading: 'Chargement…',
  download: 'Télécharger',
  retry: 'Réessayer',
  downloading: 'Téléchargement lancé',
  drm: 'Vidéo protégée (DRM) : non téléchargeable.',
  unknownSize: 'taille inconnue',
  unknownQuality: 'qualité inconnue',
  errorPrefix: 'Échec du téléchargement : ',
  downloadAria: (title: string) => `Télécharger « ${title} »`,
} as const;

/** Raisons d'échec de chrome.downloads traduites pour l'utilisateur. */
export const DOWNLOAD_ERRORS: Record<string, string> = {
  SERVER_FORBIDDEN:
    'accès refusé (403). Le lien a peut-être expiré : relancez la vidéo puis réessayez.',
  SERVER_BAD_CONTENT: 'fichier introuvable (404).',
  SERVER_UNAUTHORIZED: 'le site exige une connexion.',
  NETWORK_FAILED: 'réseau indisponible.',
  NETWORK_TIMEOUT: 'le serveur ne répond pas.',
  FILE_NO_SPACE: 'espace disque insuffisant.',
};
