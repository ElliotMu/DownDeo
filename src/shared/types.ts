/** Vidéo repérée sur le réseau par le service worker. */
export interface DetectedVideo {
  /** URL sans paramètres : sert à dédoublonner. */
  key: string;
  url: string;
  format: string;
  /** Taille en octets, null si inconnue. */
  size: number | null;
}

/** Infos lues dans la page par le content script. */
export interface PageInfo {
  title: string;
  thumbnail: string | null;
  drm: boolean;
  /** Hauteur (px) des balises <video> lues, indexée par clé d'URL. */
  heights: Record<string, number>;
}

/** Messages popup → service worker. */
export type BackgroundRequest =
  { type: 'GET_VIDEOS'; tabId: number } | { type: 'DOWNLOAD'; url: string; filename: string };

export type DownloadResponse = { ok: true; downloadId: number } | { ok: false; error: string };

/** Messages popup → content script. */
export type ContentRequest = { type: 'GET_PAGE_INFO' };
