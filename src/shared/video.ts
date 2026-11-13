import type { DetectedVideo, StreamKind, VideoVariant } from './types';

export const MIN_VIDEO_SIZE = 500 * 1024;

const VIDEO_EXTENSIONS = ['mp4', 'webm', 'm4v', 'mov', 'mkv'];

export function urlExtension(url: string): string {
  const path = new URL(url).pathname;
  const match = /\.([a-z0-9]+)$/i.exec(path);
  return match ? match[1].toLowerCase() : '';
}

export interface Detection {
  kind: StreamKind;
  format: string;
}

const HLS_TYPES = ['application/vnd.apple.mpegurl', 'application/x-mpegurl', 'audio/mpegurl'];

// Un fichier direct ne compte que s'il est lu par une balise <video> (type « media ») :
// les lecteurs MSE téléchargent via fetch/XHR des morceaux, pas des vidéos complètes.
export function classifyResponse(
  url: string,
  contentType: string,
  requestType: string,
): Detection | null {
  const ext = urlExtension(url);
  const type = contentType.split(';')[0].trim().toLowerCase();
  if (ext === 'm3u8' || HLS_TYPES.includes(type)) return { kind: 'hls', format: 'HLS' };
  if (ext === 'mpd' || type === 'application/dash+xml') return { kind: 'dash', format: 'DASH' };
  if (requestType !== 'media' || ext === 'ts' || ext === 'm4s' || type === 'video/mp2t') {
    return null;
  }
  if (VIDEO_EXTENSIONS.includes(ext)) return { kind: 'direct', format: ext.toUpperCase() };
  if (type.startsWith('video/')) {
    const sub = type.slice('video/'.length);
    const names: Record<string, string> = { quicktime: 'MOV', 'x-matroska': 'MKV' };
    return { kind: 'direct', format: names[sub] ?? sub.toUpperCase() };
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

// shortcut: ignore toute la query (jetons, signatures) ; à affiner si un site identifie ses vidéos par un paramètre.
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

export function titleFromUrl(url: string): string {
  const name = new URL(url).pathname.split('/').pop() ?? '';
  return decodeURIComponent(name).replace(/\.[a-z0-9]+$/i, '') || 'video';
}

/** Poids estimé d'un flux : débit (bits/s) × durée (s). */
export function estimateSize(bandwidth: number, duration: number | null): number | null {
  return bandwidth && duration ? Math.round((bandwidth / 8) * duration) : null;
}

export function qualityLabel(variant: VideoVariant): string | null {
  return variant.height ? `${variant.height}p` : null;
}

export function sizeLabel(variant: VideoVariant): string | null {
  const size = formatSize(variant.size);
  return size && variant.estimated ? `~ ${size}` : size;
}

// Deux fichiers directs de même durée (à 1 s près) sont la même vidéo en qualités différentes.
export function groupVideos(videos: DetectedVideo[]): DetectedVideo[] {
  const groups: DetectedVideo[] = [];
  for (const video of videos) {
    const { duration } = video;
    const twin =
      video.kind === 'direct' && duration !== null
        ? groups.find(
            (g) =>
              g.kind === 'direct' && g.duration !== null && Math.abs(g.duration - duration) < 1,
          )
        : undefined;
    if (twin) twin.variants.push(...video.variants);
    else groups.push({ ...video, variants: [...video.variants] });
  }
  for (const g of groups) g.variants.sort((a, b) => (b.height ?? 0) - (a.height ?? 0));
  return groups;
}
