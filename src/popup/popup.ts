import { DOWNLOAD_ERRORS, STRINGS } from '../shared/strings';
import type {
  BackgroundRequest,
  ContentRequest,
  DetectedVideo,
  DownloadResponse,
  PageInfo,
} from '../shared/types';
import { buildFilename, formatSize, titleFromUrl } from '../shared/video';

const list = document.getElementById('list') as HTMLElement;
// Icône générique quand la page ne fournit pas de miniature.
const FALLBACK_THUMB =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#888"/><path d="M6.5 2.5v4l3.5-2z" fill="#fff"/></svg>',
  );

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function showMessage(text: string) {
  list.replaceChildren(el('p', 'message', text));
}

const sendToBackground = <T>(message: BackgroundRequest) =>
  chrome.runtime.sendMessage<BackgroundRequest, T>(message);

async function getPageInfo(tabId: number): Promise<PageInfo | null> {
  try {
    return await chrome.tabs.sendMessage<ContentRequest, PageInfo>(tabId, {
      type: 'GET_PAGE_INFO',
    });
  } catch {
    return null; // page ouverte avant l'installation de l'extension, ou page interne de Chrome
  }
}

function renderCard(video: DetectedVideo, page: PageInfo | null): HTMLElement {
  const height = page?.heights[video.key];
  const quality = height ? `${height}p` : null;
  const title = page?.title || titleFromUrl(video.url);
  const drm = page?.drm ?? false;

  const card = el('article', drm ? 'card disabled' : 'card');
  const thumb = el('img', 'thumb');
  thumb.src = page?.thumbnail || FALLBACK_THUMB;
  thumb.alt = '';
  thumb.onerror = () => (thumb.src = FALLBACK_THUMB);

  const body = el('div', '');
  const details = [
    video.format,
    quality ?? STRINGS.unknownQuality,
    formatSize(video.size) ?? STRINGS.unknownSize,
  ];
  const button = el('button', '', STRINGS.download);
  button.setAttribute('aria-label', STRINGS.downloadAria(title));
  const status = el('p', 'status', drm ? STRINGS.drm : '');
  button.disabled = drm;

  button.onclick = async () => {
    button.disabled = true;
    status.className = 'status';
    status.textContent = STRINGS.loading;
    const fail = (reason: string) => {
      status.className = 'status error';
      status.textContent = STRINGS.errorPrefix + reason;
      button.textContent = STRINGS.retry;
      button.disabled = false;
    };
    const result = await sendToBackground<DownloadResponse>({
      type: 'DOWNLOAD',
      url: video.url,
      filename: buildFilename(title, quality, video.format),
    });
    if (!result.ok) return fail(result.error);
    status.textContent = STRINGS.downloading;
    // Les erreurs HTTP (403, 404…) n'arrivent qu'après le démarrage du téléchargement.
    chrome.downloads.onChanged.addListener(function onChanged(delta) {
      if (delta.id !== result.downloadId || !delta.state) return;
      chrome.downloads.onChanged.removeListener(onChanged);
      if (delta.state.current === 'interrupted') {
        const reason = delta.error?.current ?? '';
        fail(DOWNLOAD_ERRORS[reason] ?? reason);
      }
    });
  };

  body.append(el('h2', 'title', title), el('p', 'details', details.join(' · ')), button, status);
  card.append(thumb, body);
  return card;
}

async function init() {
  showMessage(STRINGS.loading);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return showMessage(STRINGS.empty);
  const [videos, page] = await Promise.all([
    sendToBackground<DetectedVideo[]>({ type: 'GET_VIDEOS', tabId: tab.id }),
    getPageInfo(tab.id),
  ]);
  if (!videos.length) return showMessage(page?.drm ? STRINGS.drm : STRINGS.empty);
  list.replaceChildren(...videos.map((video) => renderCard(video, page)));
}

void init();
