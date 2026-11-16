export type StreamKind = 'direct' | 'hls' | 'dash';

export type Unsupported = 'drm' | 'live' | null;

export interface VideoVariant {
  /** URL du fichier (direct), de la playlist de la variante (HLS) ou id de Representation (DASH). */
  id: string;
  /** Piste audio séparée : URL de playlist (HLS) ou id de Representation (DASH). */
  audioId: string | null;
  height: number | null;
  size: number | null;
  estimated: boolean;
}

export interface DetectedVideo {
  /** URL sans paramètres : sert à dédoublonner et identifie le téléchargement. */
  key: string;
  kind: StreamKind;
  url: string;
  format: string;
  /** Page d'origine, renvoyée comme Referer aux serveurs qui l'exigent. */
  referer: string | null;
  duration: number | null;
  variants: VideoVariant[];
  /** Clés des sous-playlists HLS, à ne pas lister comme vidéos séparées. */
  childKeys: string[];
  /** Domaines contactés au téléchargement (manifeste, segments). */
  hosts: string[];
  unsupported: Unsupported;
  pending: boolean;
}

/** Résultat de l'analyse faite par l'offscreen document ; null = pas une vidéo (audio seul). */
export type Analysis = Pick<
  DetectedVideo,
  'duration' | 'variants' | 'childKeys' | 'hosts' | 'unsupported'
> | null;

export interface PageInfo {
  title: string;
  thumbnail: string | null;
  drm: boolean;
  blob: boolean;
}

export type JobStatus = 'fetching' | 'assembling' | 'downloading' | 'done' | 'error';

/** État d'un téléchargement, stocké dans chrome.storage.session sous la clé `jobs`. */
export interface Job {
  status: JobStatus;
  percent: number | null;
  error: string | null;
  downloadId: number | null;
  /** URL blob: créée par l'offscreen document, à libérer une fois le fichier écrit. */
  blobUrl: string | null;
}

export type Jobs = Record<string, Job>;

export interface DownloadRequest {
  jobId: string;
  kind: StreamKind;
  url: string;
  variant: VideoVariant;
  filename: string;
  referer: string | null;
  hosts: string[];
}

type ToBackground<T> = { target: 'background' } & T;
type ToOffscreen<T> = { target: 'offscreen' } & T;

export type BackgroundMessage =
  | ToBackground<{ type: 'DOWNLOAD' } & DownloadRequest>
  | ToBackground<{ type: 'CANCEL'; jobId: string }>
  | ToBackground<{ type: 'CLEAR_TAB'; tabId: number }>
  | ToBackground<{ type: 'JOB_PROGRESS'; jobId: string; status: JobStatus; percent: number | null }>
  | ToBackground<{ type: 'JOB_DONE'; jobId: string; blobUrl: string; filename: string }>
  | ToBackground<{ type: 'JOB_ERROR'; jobId: string; error: string }>;

export type OffscreenMessage =
  | ToOffscreen<{ type: 'ANALYZE'; kind: StreamKind; url: string; size: number | null }>
  | ToOffscreen<{ type: 'START_JOB' } & DownloadRequest>
  | ToOffscreen<{ type: 'CANCEL_JOB'; jobId: string }>
  | ToOffscreen<{ type: 'REVOKE'; blobUrl: string }>;

export type ContentMessage = { type: 'GET_PAGE_INFO' };
