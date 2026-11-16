/** Textes de l'interface, centralisés pour une future traduction via chrome.i18n. */
export const STRINGS = {
  empty: 'Aucune vidéo détectée. Lancez la lecture d’une vidéo, puis rouvrez cette fenêtre.',
  blob: 'La vidéo de cette page est lue via un flux (blob:) que l’extension ne sait pas récupérer.',
  loading: 'Chargement…',
  analyzing: 'Analyse…',
  download: 'Télécharger',
  retry: 'Réessayer',
  cancel: 'Annuler',
  clear: 'Vider la liste',
  quality: 'Qualité',
  fetching: (percent: number) => `Téléchargement des segments : ${percent} %`,
  assembling: 'Assemblage du fichier MP4…',
  downloading: 'Enregistrement en cours (voir les téléchargements de Chrome)…',
  done: 'Téléchargement terminé.',
  drm: 'Vidéo protégée (DRM) : non téléchargeable.',
  live: 'Direct en cours : non téléchargeable.',
  unknownSize: 'taille inconnue',
  unknownQuality: 'qualité inconnue',
  errorPrefix: 'Échec du téléchargement : ',
  downloadAria: (title: string) => `Télécharger « ${title} »`,
  cancelAria: (title: string) => `Annuler le téléchargement de « ${title} »`,
  qualityAria: (title: string) => `Qualité de « ${title} »`,
} as const;

export const DOWNLOAD_ERRORS: Record<string, string> = {
  SERVER_FORBIDDEN:
    'accès refusé (403). Le lien a peut-être expiré : relancez la vidéo puis réessayez.',
  SERVER_BAD_CONTENT: 'fichier introuvable (404).',
  SERVER_UNAUTHORIZED: 'le site exige une connexion.',
  NETWORK_FAILED: 'réseau indisponible.',
  NETWORK_TIMEOUT: 'le serveur ne répond pas.',
  FILE_NO_SPACE: 'espace disque insuffisant.',
};

export function httpErrorMessage(status: number): string {
  if (status === 403) return DOWNLOAD_ERRORS.SERVER_FORBIDDEN;
  if (status === 404 || status === 410) return DOWNLOAD_ERRORS.SERVER_BAD_CONTENT;
  if (status === 401) return DOWNLOAD_ERRORS.SERVER_UNAUTHORIZED;
  return `le serveur a répondu par une erreur ${status}.`;
}

export const STREAM_ERRORS = {
  network: DOWNLOAD_ERRORS.NETWORK_FAILED,
  protected: 'flux chiffré : non téléchargeable.',
  notFound: 'cette qualité n’existe plus dans le manifeste. Relancez la vidéo puis réessayez.',
  ffmpeg: 'l’assemblage du fichier a échoué (format non pris en charge ou mémoire insuffisante).',
} as const;
