import type { ContentMessage, PageInfo } from '../shared/types';

// Signalé par le navigateur dès qu'une vidéo chiffrée (EME / DRM) est lue.
let drm = false;
document.addEventListener('encrypted', () => (drm = true), true);

const meta = (property: string) =>
  document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`)?.content || null;

function pageInfo(): PageInfo {
  const videos = [...document.querySelectorAll('video')];
  return {
    title: meta('og:title') ?? document.title,
    thumbnail: videos.find((v) => v.poster)?.poster || meta('og:image'),
    drm: drm || videos.some((v) => v.mediaKeys),
    blob: videos.some((v) => v.currentSrc.startsWith('blob:')),
  };
}

chrome.runtime.onMessage.addListener((message: ContentMessage, _sender, sendResponse) => {
  if (message.type === 'GET_PAGE_INFO') sendResponse(pageInfo());
});
