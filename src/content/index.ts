import type { ContentRequest, PageInfo } from '../shared/types';
import { urlKey } from '../shared/video';

// Signalé par le navigateur dès qu'une vidéo chiffrée (EME / DRM) est lue.
let drm = false;
document.addEventListener('encrypted', () => (drm = true), true);

const meta = (property: string) =>
  document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`)?.content || null;

function pageInfo(): PageInfo {
  const videos = [...document.querySelectorAll('video')];
  const heights: Record<string, number> = {};
  for (const video of videos) {
    if (video.currentSrc.startsWith('http') && video.videoHeight) {
      heights[urlKey(video.currentSrc)] = video.videoHeight;
    }
  }
  return {
    title: meta('og:title') ?? document.title,
    thumbnail: videos.find((v) => v.poster)?.poster || meta('og:image'),
    drm: drm || videos.some((v) => v.mediaKeys),
    heights,
  };
}

chrome.runtime.onMessage.addListener((message: ContentRequest, _sender, sendResponse) => {
  if (message.type === 'GET_PAGE_INFO') sendResponse(pageInfo());
});
