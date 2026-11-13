import { FFmpeg } from '@ffmpeg/ffmpeg';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';
import { parseDash, type DashManifest } from '../shared/dash';
import { parseHlsMaster, parseHlsMedia, type Segment } from '../shared/hls';
import { httpErrorMessage, STREAM_ERRORS } from '../shared/strings';
import type {
  Analysis,
  BackgroundMessage,
  DownloadRequest,
  OffscreenMessage,
  StreamKind,
  VideoVariant,
} from '../shared/types';
import { estimateSize, urlKey } from '../shared/video';

const CONCURRENCY = 5;
const METADATA_TIMEOUT = 10_000;

class StreamError extends Error {}

const send = (message: BackgroundMessage) => chrome.runtime.sendMessage(message);
const hostsOf = (urls: string[]) => [...new Set(urls.map((u) => new URL(u).hostname))];

async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: 'include', ...init });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new StreamError(STREAM_ERRORS.network);
  }
  if (!response.ok) throw new StreamError(httpErrorMessage(response.status));
  return response;
}

const fetchText = async (url: string) => (await fetchOk(url)).text();

const fetchDash = async (url: string) =>
  parseDash(new DOMParser().parseFromString(await fetchText(url), 'application/xml'), url);

// null : fichier audio seul.
function readMetadata(
  url: string,
): Promise<{ height: number | null; duration: number | null } | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const finish = (result: { height: number | null; duration: number | null } | null) => {
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ height: null, duration: null }), METADATA_TIMEOUT);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () =>
      finish(
        video.videoHeight === 0
          ? null
          : {
              height: video.videoHeight,
              duration: Number.isFinite(video.duration) ? video.duration : null,
            },
      );
    video.onerror = () => finish({ height: null, duration: null });
    video.src = url;
  });
}

async function analyzeDirect(url: string, size: number | null): Promise<Analysis> {
  const meta = await readMetadata(url);
  if (!meta) return null;
  return {
    duration: meta.duration,
    variants: [{ id: url, audioId: null, height: meta.height, size, estimated: false }],
    childKeys: [],
    hosts: hostsOf([url]),
    unsupported: null,
  };
}

async function analyzeHls(url: string): Promise<Analysis> {
  const text = await fetchText(url);
  const master = parseHlsMaster(text, url);
  // La durée et le chiffrement se lisent dans une playlist média (celle de la 1re variante).
  const first = master
    ? parseHlsMedia(await fetchText(master[0].url), master[0].url)
    : parseHlsMedia(text, url);
  const duration = first.duration || null;
  const variants: VideoVariant[] = master
    ? master.map((v) => ({
        id: v.url,
        audioId: v.audio,
        height: v.height,
        size: estimateSize(v.bandwidth, duration),
        estimated: true,
      }))
    : [{ id: url, audioId: null, height: null, size: null, estimated: true }];
  const children = master ? master.flatMap((v) => (v.audio ? [v.url, v.audio] : [v.url])) : [];
  return {
    duration,
    variants,
    childKeys: [...new Set(children.map(urlKey))],
    hosts: hostsOf([url, ...children, ...first.segments.map((s) => s.url)]),
    unsupported: first.encrypted ? 'drm' : first.live ? 'live' : null,
  };
}

async function analyzeDash(url: string): Promise<Analysis> {
  const manifest = await fetchDash(url);
  const audio = manifest.audio[0];
  // Une entrée par hauteur (la plus haut débit, déjà en tête du tri).
  const video = manifest.video.filter(
    (rep, i, all) => !rep.height || all.findIndex((r) => r.height === rep.height) === i,
  );
  return {
    duration: manifest.duration,
    variants: video.map((rep) => ({
      id: rep.id,
      audioId: audio?.id ?? null,
      height: rep.height,
      size: estimateSize(rep.bandwidth + (audio?.bandwidth ?? 0), manifest.duration),
      estimated: true,
    })),
    childKeys: [],
    hosts: hostsOf([
      url,
      ...[...manifest.video, ...manifest.audio].flatMap((r) => r.segments.map((s) => s.url)),
    ]),
    unsupported: manifest.drm ? 'drm' : manifest.live ? 'live' : null,
  };
}

function analyze(kind: StreamKind, url: string, size: number | null): Promise<Analysis> {
  if (kind === 'hls') return analyzeHls(url);
  if (kind === 'dash') return analyzeDash(url);
  return analyzeDirect(url, size);
}

async function resolveTracks(
  job: DownloadRequest,
): Promise<{ video: Segment[]; audio: Segment[] | null }> {
  const { variant } = job;
  if (job.kind === 'hls') {
    const load = async (url: string) => {
      const media = parseHlsMedia(await fetchText(url), url);
      if (media.encrypted) throw new StreamError(STREAM_ERRORS.protected);
      return media.segments;
    };
    return {
      video: await load(variant.id),
      audio: variant.audioId ? await load(variant.audioId) : null,
    };
  }
  const manifest: DashManifest = await fetchDash(job.url);
  if (manifest.drm) throw new StreamError(STREAM_ERRORS.protected);
  const video = manifest.video.find((r) => r.id === variant.id);
  const audio = manifest.audio.find((r) => r.id === variant.audioId);
  if (!video) throw new StreamError(STREAM_ERRORS.notFound);
  return { video: video.segments, audio: audio?.segments ?? null };
}

async function fetchSegment(
  segment: Segment,
  signal: AbortSignal,
  attempt = 0,
): Promise<Uint8Array> {
  const headers = segment.range
    ? { Range: `bytes=${segment.range[0]}-${segment.range[1]}` }
    : undefined;
  try {
    return new Uint8Array(await (await fetchOk(segment.url, { signal, headers })).arrayBuffer());
  } catch (error) {
    // Nouvel essai sur coupure réseau passagère, pas sur une erreur HTTP (403, 404…).
    if (
      signal.aborted ||
      attempt >= 2 ||
      !(error instanceof StreamError && error.message === STREAM_ERRORS.network)
    ) {
      throw error;
    }
    return fetchSegment(segment, signal, attempt + 1);
  }
}

async function fetchAll(
  segments: Segment[],
  signal: AbortSignal,
  onSegment: () => void,
): Promise<Uint8Array> {
  const parts: Uint8Array[] = new Array(segments.length);
  let next = 0;
  const worker = async () => {
    while (next < segments.length) {
      const i = next++;
      parts[i] = await fetchSegment(segments[i], signal);
      onSegment();
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, segments.length) }, worker));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

// ffmpeg.wasm (~30 Mo) n'est chargé qu'au premier flux à assembler.
let ffmpeg: Promise<FFmpeg> | null = null;
function getFFmpeg(): Promise<FFmpeg> {
  ffmpeg ??= (async () => {
    const instance = new FFmpeg();
    await instance.load({ coreURL, wasmURL });
    return instance;
  })().catch((error: unknown) => {
    ffmpeg = null;
    throw error;
  });
  return ffmpeg;
}

// shortcut: tout le fichier passe en mémoire (limite ~1 Go pour ffmpeg.wasm) ; passer à OPFS pour de très longues vidéos.
async function remux(
  jobId: string,
  video: Uint8Array,
  audio: Uint8Array | null,
): Promise<Uint8Array> {
  const ff = await getFFmpeg();
  const name = (suffix: string) => `${jobId.replace(/\W/g, '_')}-${suffix}`;
  const files = [name('video'), name('audio'), name('out.mp4')];
  try {
    await ff.writeFile(files[0], video);
    if (audio) await ff.writeFile(files[1], audio);
    const inputs = audio
      ? ['-i', files[0], '-i', files[1], '-map', '0:v', '-map', '1:a']
      : ['-i', files[0], '-map', '0:v', '-map', '0:a?'];
    const code = await ff.exec([...inputs, '-c', 'copy', '-movflags', '+faststart', files[2]]);
    if (code !== 0) throw new StreamError(STREAM_ERRORS.ffmpeg);
    return (await ff.readFile(files[2])) as Uint8Array;
  } finally {
    for (const file of files) await ff.deleteFile(file).catch(() => undefined);
  }
}

const jobs = new Map<string, AbortController>();

async function runJob(job: DownloadRequest) {
  const controller = new AbortController();
  jobs.get(job.jobId)?.abort();
  jobs.set(job.jobId, controller);
  const { signal } = controller;
  try {
    const tracks = await resolveTracks(job);
    const total = tracks.video.length + (tracks.audio?.length ?? 0);
    let done = 0;
    let lastPercent = -1;
    const onSegment = () => {
      const percent = Math.floor((++done / total) * 100);
      if (percent === lastPercent || signal.aborted) return;
      lastPercent = percent;
      void send({
        target: 'background',
        type: 'JOB_PROGRESS',
        jobId: job.jobId,
        status: 'fetching',
        percent,
      });
    };
    const video = await fetchAll(tracks.video, signal, onSegment);
    const audio = tracks.audio && (await fetchAll(tracks.audio, signal, onSegment));
    if (signal.aborted) return;
    void send({
      target: 'background',
      type: 'JOB_PROGRESS',
      jobId: job.jobId,
      status: 'assembling',
      percent: null,
    });
    const mp4 = await remux(job.jobId, video, audio);
    if (signal.aborted) return;
    const blobUrl = URL.createObjectURL(new Blob([mp4 as BlobPart], { type: 'video/mp4' }));
    void send({
      target: 'background',
      type: 'JOB_DONE',
      jobId: job.jobId,
      blobUrl,
      filename: job.filename,
    });
  } catch (error) {
    if (signal.aborted) return;
    controller.abort(); // arrête les autres requêtes en cours
    const message = error instanceof StreamError ? error.message : STREAM_ERRORS.ffmpeg;
    if (!(error instanceof StreamError)) console.error('Video Grabber :', error);
    void send({ target: 'background', type: 'JOB_ERROR', jobId: job.jobId, error: message });
  } finally {
    if (jobs.get(job.jobId) === controller) jobs.delete(job.jobId);
  }
}

chrome.runtime.onMessage.addListener((message: OffscreenMessage, _sender, sendResponse) => {
  if (message.target !== 'offscreen') return false;
  switch (message.type) {
    case 'ANALYZE':
      analyze(message.kind, message.url, message.size).then(sendResponse, (error: unknown) => {
        console.warn('Video Grabber : analyse impossible', message.url, error);
        sendResponse(undefined); // le service worker garde la vidéo avec des infos partielles
      });
      return true;
    case 'START_JOB':
      void runJob(message);
      return false;
    case 'CANCEL_JOB':
      jobs.get(message.jobId)?.abort();
      return false;
    case 'REVOKE':
      URL.revokeObjectURL(message.blobUrl);
      return false;
  }
});
