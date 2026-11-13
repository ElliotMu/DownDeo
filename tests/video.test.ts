import { describe, expect, it } from 'vitest';
import type { DetectedVideo } from '../src/shared/types';
import {
  buildFilename,
  classifyResponse,
  estimateSize,
  formatSize,
  groupVideos,
  sizeLabel,
  titleFromUrl,
  totalSize,
  urlKey,
} from '../src/shared/video';

describe('classifyResponse', () => {
  it('accepte les fichiers vidéo lus par une balise <video>', () => {
    expect(classifyResponse('https://a.com/v.mp4?x=1', '', 'media')).toEqual({
      kind: 'direct',
      format: 'MP4',
    });
    expect(classifyResponse('https://a.com/s', 'video/webm; codecs=vp9', 'media')?.format).toBe(
      'WEBM',
    );
    expect(classifyResponse('https://a.com/s', 'video/quicktime', 'media')?.format).toBe('MOV');
  });
  it('repère les manifestes HLS et DASH, quel que soit le type de requête', () => {
    const hls = classifyResponse(
      'https://a.com/m',
      'application/vnd.apple.mpegurl',
      'xmlhttprequest',
    );
    expect(hls?.kind).toBe('hls');
    expect(classifyResponse('https://a.com/master.m3u8?t=1', '', 'other')?.kind).toBe('hls');
    expect(classifyResponse('https://a.com/v.mpd', '', 'xmlhttprequest')?.kind).toBe('dash');
  });
  it('exclut audio, segments, morceaux MSE et autres', () => {
    expect(classifyResponse('https://a.com/a.mp3', 'audio/mpeg', 'media')).toBeNull();
    expect(classifyResponse('https://a.com/seg1.ts', 'video/mp2t', 'media')).toBeNull();
    expect(classifyResponse('https://a.com/c.m4s', 'video/iso.segment', 'media')).toBeNull();
    expect(classifyResponse('https://a.com/c.mp4', 'video/mp4', 'xmlhttprequest')).toBeNull();
    expect(classifyResponse('https://a.com/app.js', 'text/javascript', 'script')).toBeNull();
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

const direct = (key: string, duration: number | null, height: number): DetectedVideo => ({
  key,
  kind: 'direct',
  url: key,
  format: 'MP4',
  referer: null,
  duration,
  variants: [{ id: key, audioId: null, height, size: 1, estimated: false }],
  childKeys: [],
  hosts: [],
  unsupported: null,
  pending: false,
});

describe('groupVideos', () => {
  it('regroupe les fichiers de même durée, meilleure qualité en premier', () => {
    const groups = groupVideos([
      direct('a', 60.2, 720),
      direct('b', 60.6, 1080),
      direct('c', 30, 480),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].variants.map((v) => v.height)).toEqual([1080, 720]);
  });
  it('ne regroupe pas les durées inconnues', () => {
    expect(groupVideos([direct('a', null, 720), direct('b', null, 1080)])).toHaveLength(2);
  });
});

describe('estimateSize / sizeLabel', () => {
  it('estime débit × durée et le marque « ~ »', () => {
    expect(estimateSize(8_000_000, 10)).toBe(10_000_000);
    expect(estimateSize(8_000_000, null)).toBeNull();
    const variant = {
      id: 'x',
      audioId: null,
      height: 720,
      size: 10 * 1024 * 1024,
      estimated: true,
    };
    expect(sizeLabel(variant)).toBe('~ 10,0 Mo');
  });
});
