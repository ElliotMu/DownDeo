import { STRINGS } from '../shared/strings';
import type {
  BackgroundMessage,
  ContentMessage,
  DetectedVideo,
  Job,
  Jobs,
  PageInfo,
  VideoVariant,
} from '../shared/types';
import {
  buildFilename,
  groupVideos,
  qualityLabel,
  sizeLabel,
  titleFromUrl,
  urlExtension,
} from '../shared/video';

const list = document.getElementById('list') as HTMLElement;
const clearButton = document.getElementById('clear') as HTMLButtonElement;
const FALLBACK_THUMB =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#888"/><path d="M6.5 2.5v4l3.5-2z" fill="#fff"/></svg>',
  );

let tabKey = '';
let page: PageInfo | null = null;
let videos: DetectedVideo[] = [];
let jobs: Jobs = {};
const selected = new Map<string, string>();

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

const send = (message: BackgroundMessage) => chrome.runtime.sendMessage(message);

async function getPageInfo(tabId: number): Promise<PageInfo | null> {
  const ask = () =>
    chrome.tabs.sendMessage<ContentMessage, PageInfo>(tabId, { type: 'GET_PAGE_INFO' });
  try {
    return await ask();
  } catch {
    // Onglet ouvert avant l'installation ou le rechargement de l'extension : son content script
    // est déconnecté, on le réinjecte.
    try {
      const files = chrome.runtime.getManifest().content_scripts?.[0]?.js ?? [];
      await chrome.scripting.executeScript({ target: { tabId }, files });
      return await ask();
    } catch {
      return null; // page interne de Chrome
    }
  }
}

const variantLabel = (v: VideoVariant) =>
  `${qualityLabel(v) ?? STRINGS.unknownQuality} — ${sizeLabel(v) ?? STRINGS.unknownSize}`;

function jobStatus(job: Job | undefined): string {
  if (!job) return '';
  if (job.status === 'fetching') return STRINGS.fetching(job.percent ?? 0);
  if (job.status === 'assembling') return STRINGS.assembling;
  if (job.status === 'downloading') return STRINGS.downloading;
  if (job.status === 'done') return STRINGS.done;
  return STRINGS.errorPrefix + (job.error ?? '');
}

function renderCard(video: DetectedVideo): HTMLElement {
  const variant = video.variants.find((v) => v.id === selected.get(video.key)) ?? video.variants[0];
  const job = jobs[video.key] as Job | undefined;
  const active =
    job?.status === 'fetching' || job?.status === 'assembling' || job?.status === 'downloading';
  const unsupported = page?.drm ? 'drm' : video.unsupported;
  const title = page?.title || titleFromUrl(video.url);
  const quality = qualityLabel(variant);

  const card = el(
    'article',
    ['card', unsupported && 'disabled', video.pending && 'pending'].filter(Boolean).join(' '),
  );
  const thumb = el('img', 'thumb');
  thumb.src = page?.thumbnail || FALLBACK_THUMB;
  thumb.alt = '';
  thumb.onerror = () => (thumb.src = FALLBACK_THUMB);

  const details = video.pending
    ? STRINGS.analyzing
    : [
        video.format,
        quality ?? STRINGS.unknownQuality,
        sizeLabel(variant) ?? STRINGS.unknownSize,
      ].join(' · ');
  const actions = el('div', 'actions');

  if (video.variants.length > 1) {
    const select = el('select');
    select.dataset.focus = `quality:${video.key}`;
    select.setAttribute('aria-label', STRINGS.qualityAria(title));
    select.disabled = active || !!unsupported;
    for (const v of video.variants) {
      const option = el('option', '', variantLabel(v));
      option.value = v.id;
      option.selected = v === variant;
      select.append(option);
    }
    select.onchange = () => {
      selected.set(video.key, select.value);
      render();
    };
    actions.append(select);
  }

  const button = el(
    'button',
    active ? 'secondary' : '',
    active ? STRINGS.cancel : job?.status === 'error' ? STRINGS.retry : STRINGS.download,
  );
  button.dataset.focus = `action:${video.key}`;
  button.setAttribute(
    'aria-label',
    active ? STRINGS.cancelAria(title) : STRINGS.downloadAria(title),
  );
  button.disabled = video.pending || !!unsupported;
  button.onclick = () => {
    button.disabled = true;
    if (active) return void send({ target: 'background', type: 'CANCEL', jobId: video.key });
    const ext = video.kind === 'direct' ? urlExtension(variant.id) || video.format : 'mp4';
    void send({
      target: 'background',
      type: 'DOWNLOAD',
      jobId: video.key,
      kind: video.kind,
      url: video.url,
      variant,
      filename: buildFilename(title, quality, ext),
      referer: video.referer,
      hosts: video.hosts,
    });
  };
  actions.append(button);

  const statusText = unsupported ? STRINGS[unsupported] : jobStatus(job);
  const status = el(
    'p',
    job?.status === 'error' && !unsupported ? 'status error' : 'status',
    statusText,
  );
  const body = el('div');
  body.append(el('h2', 'title', title), el('p', 'details', details), actions, status);
  if (job?.status === 'fetching') {
    const progress = el('progress');
    progress.max = 100;
    progress.value = job.percent ?? 0;
    progress.setAttribute('aria-label', statusText);
    body.append(progress);
  }
  card.append(thumb, body);
  return card;
}

function render() {
  // Les cartes sont reconstruites à chaque changement : on rend le focus clavier à son élément.
  const focus = (document.activeElement as HTMLElement | null)?.dataset.focus;
  const groups = groupVideos(videos);
  clearButton.hidden = !groups.length;
  if (!groups.length) {
    const message = page?.drm ? STRINGS.drm : page?.blob ? STRINGS.blob : STRINGS.empty;
    list.replaceChildren(el('p', 'message', message));
  } else {
    list.replaceChildren(...groups.map(renderCard));
  }
  if (focus) list.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`)?.focus();
}

async function init() {
  list.replaceChildren(el('p', 'message', STRINGS.loading));
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) {
    const tabId = tab.id;
    tabKey = `tab:${tabId}`;
    clearButton.setAttribute('aria-label', STRINGS.clear);
    clearButton.title = STRINGS.clear;
    clearButton.onclick = () => void send({ target: 'background', type: 'CLEAR_TAB', tabId });
    const [stored, info] = await Promise.all([
      chrome.storage.session.get([tabKey, 'jobs']),
      getPageInfo(tab.id),
    ]);
    videos = (stored[tabKey] as DetectedVideo[] | undefined) ?? [];
    jobs = (stored.jobs as Jobs | undefined) ?? {};
    page = info;
  }
  render();
}

chrome.storage.session.onChanged.addListener((changes) => {
  if (tabKey && changes[tabKey])
    videos = (changes[tabKey].newValue as DetectedVideo[] | undefined) ?? [];
  if (changes.jobs) jobs = (changes.jobs.newValue as Jobs | undefined) ?? {};
  render();
});

void init();
