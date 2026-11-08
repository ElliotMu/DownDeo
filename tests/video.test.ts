import { describe, expect, it } from 'vitest';
import {
  buildFilename,
  formatSize,
  titleFromUrl,
  totalSize,
  urlKey,
  videoFormat,
} from '../src/shared/video';

describe('videoFormat', () => {
  it('accepte les fichiers vidéo', () => {
    expect(videoFormat('https://a.com/v.mp4?x=1', '')).toBe('MP4');
    expect(videoFormat('https://a.com/stream', 'video/webm; codecs=vp9')).toBe('WEBM');
    expect(videoFormat('https://a.com/stream', 'video/quicktime')).toBe('MOV');
  });
  it('exclut audio, segments, playlists et autres', () => {
    expect(videoFormat('https://a.com/a.mp3', 'audio/mpeg')).toBeNull();
    expect(videoFormat('https://a.com/seg1.ts', 'video/mp2t')).toBeNull();
    expect(videoFormat('https://a.com/chunk.m4s', 'video/iso.segment')).toBeNull();
    expect(videoFormat('https://a.com/master.m3u8', 'application/vnd.apple.mpegurl')).toBeNull();
    expect(videoFormat('https://a.com/app.js', 'text/javascript')).toBeNull();
  });
});

describe('totalSize', () => {
  it('préfère le total de Content-Range', () => {
    expect(totalSize('bytes 0-1023/5000000', '1024')).toBe(5000000);
  });
  it('utilise Content-Length sans Range', () => {
    expect(totalSize(undefined, '2048')).toBe(2048);
  });
  it('renvoie null si le total est inconnu', () => {
    expect(totalSize('bytes 0-1023/*', '1024')).toBeNull();
    expect(totalSize(undefined, undefined)).toBeNull();
  });
});

describe('urlKey', () => {
  it('ignore les paramètres de jeton', () => {
    expect(urlKey('https://a.com/v.mp4?token=1')).toBe(urlKey('https://a.com/v.mp4?token=2'));
  });
});

describe('formatSize', () => {
  it('formate en unités françaises', () => {
    expect(formatSize(512)).toBe('512 o');
    expect(formatSize(1536 * 1024)).toBe('1,5 Mo');
    expect(formatSize(null)).toBeNull();
  });
});

describe('buildFilename', () => {
  it('nettoie le titre et ajoute qualité + extension', () => {
    expect(buildFilename('Mon: titre / test?\\', '1080p', 'MP4')).toBe(
      'Mon titre test - 1080p.mp4',
    );
    expect(buildFilename('***', null, 'webm')).toBe('video.webm');
    expect(buildFilename('a'.repeat(300), null, 'mp4')).toHaveLength(124);
  });
});

describe('titleFromUrl', () => {
  it('extrait le nom du fichier', () => {
    expect(titleFromUrl('https://a.com/dir/Ma%20video.mp4?x=1')).toBe('Ma video');
  });
});
