import { describe, expect, it } from 'vitest';
import { parseHlsMaster, parseHlsMedia } from '../src/shared/hls';

const MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="en",DEFAULT=NO,URI="audio/en.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="fr",DEFAULT=YES,URI="audio/fr.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2",AUDIO="aud"
360/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,AUDIO="aud"
https://cdn.b.com/1080/index.m3u8?sig=1
#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080,AUDIO="aud"
1080-low/index.m3u8
#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=100000,URI="iframe.m3u8"
`;

describe('parseHlsMaster', () => {
  it('liste les variantes triées, dédoublonnées par hauteur, avec l’audio par défaut', () => {
    const audio = 'https://a.com/video/audio/fr.m3u8';
    expect(parseHlsMaster(MASTER, 'https://a.com/video/master.m3u8')).toEqual([
      { url: 'https://cdn.b.com/1080/index.m3u8?sig=1', bandwidth: 5000000, height: 1080, audio },
      { url: 'https://a.com/video/360/index.m3u8', bandwidth: 800000, height: 360, audio },
    ]);
  });
  it('renvoie null pour une playlist média', () => {
    expect(parseHlsMaster('#EXTM3U\n#EXTINF:4,\nseg0.ts\n', 'https://a.com/')).toBeNull();
  });
});

describe('parseHlsMedia', () => {
  it('lit segments, durée et fin de playlist', () => {
    const media = parseHlsMedia(
      '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\nseg0.ts\n#EXTINF:3.5,\nseg1.ts\n#EXT-X-ENDLIST\n',
      'https://a.com/v/index.m3u8',
    );
    expect(media).toEqual({
      segments: [{ url: 'https://a.com/v/seg0.ts' }, { url: 'https://a.com/v/seg1.ts' }],
      duration: 7.5,
      encrypted: false,
      live: false,
    });
  });
  it('gère EXT-X-MAP et EXT-X-BYTERANGE', () => {
    const media = parseHlsMedia(
      [
        '#EXTM3U',
        '#EXT-X-MAP:URI="file.mp4",BYTERANGE="100@0"',
        '#EXTINF:4,',
        '#EXT-X-BYTERANGE:500@100',
        'file.mp4',
        '#EXTINF:4,',
        '#EXT-X-BYTERANGE:300',
        'file.mp4',
        '#EXT-X-ENDLIST',
      ].join('\n'),
      'https://a.com/',
    );
    expect(media.segments).toEqual([
      { url: 'https://a.com/file.mp4', range: [0, 99] },
      { url: 'https://a.com/file.mp4', range: [100, 599] },
      { url: 'https://a.com/file.mp4', range: [600, 899] },
    ]);
  });
  it('signale le chiffrement et le direct', () => {
    const media = parseHlsMedia(
      '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:4,\ns.ts\n',
      'https://a.com/',
    );
    expect(media.encrypted).toBe(true);
    expect(media.live).toBe(true);
    const clear = parseHlsMedia('#EXT-X-KEY:METHOD=NONE\n#EXT-X-ENDLIST', 'https://a.com/');
    expect(clear.encrypted).toBe(false);
  });
});
