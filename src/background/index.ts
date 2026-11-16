import { DOWNLOAD_ERRORS } from '../shared/strings';
import type {
  Analysis,
  BackgroundMessage,
  DetectedVideo,
  DownloadRequest,
  Job,
  Jobs,
  OffscreenMessage,
} from '../shared/types';
import { classifyResponse, MIN_VIDEO_SIZE, totalSize, urlKey } from '../shared/video';

// Tout l'état vit dans chrome.storage.session : le service worker peut être arrêté à tout moment.
const tabKey = (tabId: number) => `tab:${tabId}`;

async function getVideos(tabId: number): Promise<DetectedVideo[]> {
  const key = tabKey(tabId);
  return ((await chrome.storage.session.get(key))[key] as DetectedVideo[] | undefined) ?? [];
}

// Les réponses arrivent en rafale : les lectures/écritures sont sérialisées pour ne rien perdre.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch((error: unknown) => console.warn('Video Grabber :', error));
  return run;
}

function updateTab(tabId: number, change: (videos: DetectedVideo[]) => DetectedVideo[] | null) {
  return serial(async () => {
    const next = change(await getVideos(tabId));
    if (!next) return;
    await chrome.storage.session.set({ [tabKey(tabId)]: next });
    const count = next.filter((v) => !v.pending).length;
    await chrome.action
      .setBadgeText({ tabId, text: count ? String(count) : '' })
      .catch(() => undefined);
  });
}

function updateJob(jobId: string, change: (job: Job | undefined) => Job | null) {
  return serial(async () => {
    const jobs = ((await chrome.storage.session.get('jobs')).jobs as Jobs | undefined) ?? {};
    const next = change(jobs[jobId]);
    const others = Object.entries(jobs).filter(([id]) => id !== jobId);
    await chrome.storage.session.set({
      jobs: Object.fromEntries(next ? [...others, [jobId, next]] : others),
    });
  });
}

const newJob = (patch: Partial<Job>): Job => ({
  status: 'fetching',
  percent: null,
  error: null,
  downloadId: null,
  blobUrl: null,
  ...patch,
});

const OFFSCREEN_URL = 'src/offscreen/offscreen.html';
let creatingOffscreen: Promise<void> | null = null;

function ensureOffscreen(): Promise<void> {
  // Une seule promesse partagée : des appels simultanés créeraient deux documents (refusé par Chrome).
  creatingOffscreen ??= (async () => {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    if (contexts.length) return;
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: [
        chrome.offscreen.Reason.DOM_PARSER,
        chrome.offscreen.Reason.WORKERS,
        chrome.offscreen.Reason.BLOBS,
      ],
      justification:
        'Lire les métadonnées des vidéos et assembler les flux HLS/DASH avec ffmpeg.wasm.',
    });
  })().finally(() => (creatingOffscreen = null));
  return creatingOffscreen;
}

async function toOffscreen<T>(message: OffscreenMessage): Promise<T> {
  await ensureOffscreen();
  return chrome.runtime.sendMessage<OffscreenMessage, T>(message);
}

function ruleId(host: string): number {
  let hash = 0;
  for (const char of host) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_000;
  return hash + 1;
}

// Certains serveurs refusent les requêtes sans le Referer de leur page ; les requêtes de
// l'extension sont celles hors onglet (TAB_ID_NONE).
async function allowReferer(hosts: string[], referer: string | null) {
  if (!referer || !hosts.length) return;
  const origin = new URL(referer).origin;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: hosts.map(ruleId),
    addRules: hosts.map((host) => ({
      id: ruleId(host),
      action: {
        type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
        requestHeaders: [
          {
            header: 'referer',
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: referer,
          },
          {
            header: 'origin',
            operation: chrome.declarativeNetRequest.HeaderOperation.SET,
            value: origin,
          },
        ],
      },
      condition: { requestDomains: [host], tabIds: [chrome.tabs.TAB_ID_NONE] },
    })),
  });
}

async function analyze(tabId: number, video: DetectedVideo) {
  let analysis: Analysis | undefined;
  try {
    await allowReferer([new URL(video.url).hostname], video.referer);
    analysis = await toOffscreen<Analysis | undefined>({
      target: 'offscreen',
      type: 'ANALYZE',
      kind: video.kind,
      url: video.url,
      size: video.variants[0]?.size ?? null,
    });
  } catch (error) {
    console.warn('Video Grabber : analyse impossible', error);
  }
  await updateTab(tabId, (videos) => {
    if (analysis === null) return videos.filter((v) => v.key !== video.key); // audio seul
    const childKeys = analysis?.childKeys ?? [];
    return videos
      .filter((v) => !childKeys.includes(v.key)) // sous-playlists listées avant l'analyse du maître
      .map((v) => (v.key === video.key ? { ...v, ...analysis, pending: false } : v));
  });
}

const header = (headers: chrome.webRequest.HttpHeader[] | undefined, name: string) =>
  headers?.find((h) => h.name.toLowerCase() === name)?.value;

chrome.webRequest.onHeadersReceived.addListener(
  ({ tabId, url, statusCode, responseHeaders, type, initiator }): undefined => {
    if (tabId < 0 || statusCode >= 400 || !url.startsWith('http')) return;
    const detection = classifyResponse(url, header(responseHeaders, 'content-type') ?? '', type);
    if (!detection) return;
    const size =
      detection.kind === 'direct'
        ? totalSize(
            header(responseHeaders, 'content-range'),
            header(responseHeaders, 'content-length'),
          )
        : null;
    if (size !== null && size < MIN_VIDEO_SIZE) return;
    const key = urlKey(url);
    const video: DetectedVideo = {
      key,
      kind: detection.kind,
      url,
      format: detection.format,
      referer: initiator?.startsWith('http') ? `${initiator}/` : null,
      duration: null,
      variants: [{ id: url, audioId: null, height: null, size, estimated: false }],
      childKeys: [],
      hosts: [new URL(url).hostname],
      unsupported: null,
      pending: true,
    };
    let added = false;
    void updateTab(tabId, (videos) => {
      if (videos.some((v) => v.childKeys.includes(key))) return null;
      const existing = videos.find((v) => v.key === key);
      if (!existing) {
        added = true;
        return [...videos, video];
      }
      // Même ressource : on garde l'URL la plus récente (jeton frais).
      if (existing.url === url || existing.kind !== 'direct') return null;
      return videos.map((v) =>
        v === existing
          ? {
              ...v,
              url,
              variants: v.variants.map((variant) => ({
                ...variant,
                id: url,
                size: size ?? variant.size,
              })),
            }
          : v,
      );
    }).then(() => {
      if (added) return analyze(tabId, video);
    });
  },
  { urls: ['<all_urls>'], types: ['media', 'xmlhttprequest', 'other'] },
  ['responseHeaders'],
);

// Nouvelle page dans l'onglet : on vide sa liste.
chrome.webRequest.onBeforeRequest.addListener(
  ({ tabId }): undefined => {
    if (tabId >= 0) void updateTab(tabId, () => []);
  },
  { urls: ['<all_urls>'], types: ['main_frame'] },
);

chrome.tabs.onRemoved.addListener((tabId) => {
  void serial(() => chrome.storage.session.remove(tabKey(tabId)));
});

async function saveFile(jobId: string, url: string, filename: string, blobUrl: string | null) {
  try {
    const downloadId = await chrome.downloads.download({ url, filename });
    await updateJob(jobId, () => newJob({ status: 'downloading', downloadId, blobUrl }));
  } catch (error) {
    await updateJob(jobId, () => newJob({ status: 'error', error: String(error) }));
  }
}

async function startDownload(request: DownloadRequest) {
  await updateJob(request.jobId, () =>
    newJob({ status: request.kind === 'direct' ? 'downloading' : 'fetching' }),
  );
  await allowReferer(request.hosts, request.referer);
  if (request.kind === 'direct')
    return saveFile(request.jobId, request.variant.id, request.filename, null);
  await toOffscreen<unknown>({ ...request, target: 'offscreen', type: 'START_JOB' });
}

async function cancel(jobId: string) {
  const job = ((await chrome.storage.session.get('jobs')).jobs as Jobs | undefined)?.[jobId];
  if (job?.downloadId != null) await chrome.downloads.cancel(job.downloadId).catch(() => undefined);
  else
    await toOffscreen<unknown>({ target: 'offscreen', type: 'CANCEL_JOB', jobId }).catch(
      () => undefined,
    );
  await updateJob(jobId, () => null);
}

chrome.downloads.onChanged.addListener(async (delta) => {
  if (!delta.state && !delta.error) return;
  const jobs = ((await chrome.storage.session.get('jobs')).jobs as Jobs | undefined) ?? {};
  const entry = Object.entries(jobs).find(([, job]) => job.downloadId === delta.id);
  if (!entry) return;
  const [jobId, job] = entry;
  const state = delta.state?.current;
  if (state !== 'complete' && state !== 'interrupted') return;
  if (job.blobUrl)
    void toOffscreen<unknown>({ target: 'offscreen', type: 'REVOKE', blobUrl: job.blobUrl }).catch(
      () => undefined,
    );
  const reason = delta.error?.current ?? '';
  await updateJob(jobId, () => {
    if (state === 'complete') return newJob({ status: 'done' });
    if (reason === 'USER_CANCELED') return null;
    return newJob({ status: 'error', error: DOWNLOAD_ERRORS[reason] ?? reason });
  });
});

// Les vidéos en cours de téléchargement restent listées, sinon on perdrait le bouton Annuler.
async function clearTab(tabId: number) {
  const jobs = ((await chrome.storage.session.get('jobs')).jobs as Jobs | undefined) ?? {};
  const busy = ['fetching', 'assembling', 'downloading'];
  await updateTab(tabId, (videos) =>
    videos.filter((v) => busy.includes(jobs[v.key]?.status ?? '')),
  );
}

chrome.runtime.onMessage.addListener((message: BackgroundMessage) => {
  if (message.target !== 'background') return false;
  switch (message.type) {
    case 'DOWNLOAD':
      startDownload(message).catch((error: unknown) =>
        updateJob(message.jobId, () => newJob({ status: 'error', error: String(error) })),
      );
      return false;
    case 'CANCEL':
      void cancel(message.jobId);
      return false;
    case 'CLEAR_TAB':
      void clearTab(message.tabId);
      return false;
    case 'JOB_PROGRESS':
      void updateJob(message.jobId, (job) =>
        job ? newJob({ status: message.status, percent: message.percent }) : null,
      );
      return false;
    case 'JOB_ERROR':
      void updateJob(message.jobId, (job) =>
        job ? newJob({ status: 'error', error: message.error }) : null,
      );
      return false;
    case 'JOB_DONE':
      void saveFile(message.jobId, message.blobUrl, message.filename, message.blobUrl);
      return false;
  }
});
