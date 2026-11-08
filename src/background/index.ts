import type { BackgroundRequest, DetectedVideo, DownloadResponse } from '../shared/types';
import { MIN_VIDEO_SIZE, totalSize, urlKey, videoFormat } from '../shared/video';

// L'état vit dans chrome.storage.session : le service worker peut être arrêté à tout moment.
const storageKey = (tabId: number) => `tab:${tabId}`;

async function getVideos(tabId: number): Promise<DetectedVideo[]> {
  const key = storageKey(tabId);
  return ((await chrome.storage.session.get(key))[key] as DetectedVideo[] | undefined) ?? [];
}

// Les réponses arrivent en rafale : on sérialise les lectures/écritures pour ne rien perdre.
let queue = Promise.resolve();
function update(tabId: number, change: (videos: DetectedVideo[]) => DetectedVideo[] | null) {
  queue = queue
    .then(async () => {
      const next = change(await getVideos(tabId));
      if (!next) return;
      await chrome.storage.session.set({ [storageKey(tabId)]: next });
      await chrome.action.setBadgeText({ tabId, text: next.length ? String(next.length) : '' });
    })
    .catch((error: unknown) => console.warn('Video Grabber :', error));
}

function header(headers: chrome.webRequest.HttpHeader[] | undefined, name: string) {
  return headers?.find((h) => h.name.toLowerCase() === name)?.value;
}

chrome.webRequest.onHeadersReceived.addListener(
  ({ tabId, url, statusCode, responseHeaders }): undefined => {
    if (tabId < 0 || statusCode >= 400 || !url.startsWith('http')) return;
    const format = videoFormat(url, header(responseHeaders, 'content-type') ?? '');
    if (!format) return;
    const size = totalSize(
      header(responseHeaders, 'content-range'),
      header(responseHeaders, 'content-length'),
    );
    if (size !== null && size < MIN_VIDEO_SIZE) return;
    const key = urlKey(url);
    update(tabId, (videos) => {
      const existing = videos.find((v) => v.key === key);
      if (!existing) return [...videos, { key, url, format, size }];
      // Même vidéo : on garde l'URL la plus récente (jeton frais) et la taille connue.
      if (existing.url === url && (existing.size ?? 0) >= (size ?? 0)) return null;
      return videos.map((v) => (v === existing ? { ...v, url, size: size ?? v.size } : v));
    });
  },
  { urls: ['<all_urls>'], types: ['media', 'xmlhttprequest', 'other'] },
  ['responseHeaders'],
);

// Nouvelle page dans l'onglet : on vide sa liste.
chrome.webRequest.onBeforeRequest.addListener(
  ({ tabId }): undefined => {
    if (tabId >= 0) update(tabId, () => []);
  },
  { urls: ['<all_urls>'], types: ['main_frame'] },
);

chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove(storageKey(tabId));
});

chrome.runtime.onMessage.addListener((message: BackgroundRequest, _sender, sendResponse) => {
  if (message.type === 'GET_VIDEOS') {
    queue.then(() => getVideos(message.tabId)).then(sendResponse);
    return true;
  }
  if (message.type === 'DOWNLOAD') {
    chrome.downloads
      .download({ url: message.url, filename: message.filename })
      .then(
        (downloadId): DownloadResponse => ({ ok: true, downloadId }),
        (error: unknown): DownloadResponse => ({ ok: false, error: String(error) }),
      )
      .then(sendResponse);
    return true;
  }
  return false;
});
