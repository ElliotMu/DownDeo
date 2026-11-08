/** Fonctions pures de détection et de formatage (testées dans tests/). */

export const MIN_VIDEO_SIZE = 500 * 1024;

const VIDEO_EXTENSIONS = ['mp4', 'webm', 'm4v', 'mov', 'mkv'];

/** Extension de fichier de l'URL, en minuscules ('' si aucune). */
export function urlExtension(url: string): string {
  const path = new URL(url).pathname;
  const match = /\.([a-z0-9]+)$/i.exec(path);
  return match ? match[1].toLowerCase() : '';
}

/**
 * Format (ex. « MP4 ») si la réponse est un fichier vidéo complet, sinon null.
 * Les playlists HLS/DASH et les segments (.ts, .m4s) sont exclus à cette étape.
 */
export function videoFormat(url: string, contentType: string): string | null {
  const ext = urlExtension(url);
  if (ext === 'ts' || ext === 'm4s') return null;
  const type = contentType.split(';')[0].trim().toLowerCase();
  if (VIDEO_EXTENSIONS.includes(ext)) return ext.toUpperCase();
  if (type.startsWith('video/')) {
    if (type === 'video/mp2t') return null; // segment HLS
    const sub = type.slice('video/'.length);
    return (
      ({ quicktime: 'MOV', 'x-matroska': 'MKV' } as Record<string, string>)[sub] ??
      sub.toUpperCase()
    );
  }
  return null;
}

/** Taille totale depuis Content-Range (« bytes 0-1/12345 ») ou Content-Length. */
export function totalSize(
  contentRange: string | undefined,
  contentLength: string | undefined,
): number | null {
  const total = contentRange ? /\/(\d+)$/.exec(contentRange)?.[1] : undefined;
  if (total) return Number(total);
  if (!contentRange && contentLength) return Number(contentLength);
  return null;
}

/**
 * Clé de dédoublonnage : l'URL sans paramètres.
 * shortcut: ignore toute la query (jetons, signatures, plages) ; à affiner si un site
 * identifie ses vidéos par un paramètre d'URL.
 */
export function urlKey(url: string): string {
  const u = new URL(url);
  return u.origin + u.pathname;
}

export function formatSize(bytes: number | null): string | null {
  if (bytes === null) return null;
  const units = ['o', 'Ko', 'Mo', 'Go'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(i === 0 ? 0 : 1).replace('.', ',')} ${units[i]}`;
}

/** Nom de fichier : titre nettoyé + qualité + extension, ex. « Mon titre - 1080p.mp4 ». */
export function buildFilename(title: string, quality: string | null, ext: string): string {
  const clean = title
    // Caractères interdits par Windows, y compris les caractères de contrôle.
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 120);
  const base = clean || 'video';
  return `${base}${quality ? ` - ${quality}` : ''}.${ext.toLowerCase()}`;
}

/** Nom lisible tiré de l'URL, utilisé quand la page ne fournit pas de titre. */
export function titleFromUrl(url: string): string {
  const name = new URL(url).pathname.split('/').pop() ?? '';
  return decodeURIComponent(name).replace(/\.[a-z0-9]+$/i, '') || 'video';
}
