// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { parseDash, parseIsoDuration } from '../src/shared/dash';

const parse = (xml: string) =>
  parseDash(
    new DOMParser().parseFromString(xml, 'application/xml'),
    'https://a.com/v/manifest.mpd',
  );

const TEMPLATE = `<?xml version="1.0"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT10S">
  <Period>
    <AdaptationSet contentType="video" mimeType="video/mp4">
      <SegmentTemplate initialization="$RepresentationID$/init.mp4" media="$RepresentationID$/seg-$Number%03d$.m4s" startNumber="1" timescale="1000" duration="4000"/>
      <Representation id="v1080" bandwidth="4000000" height="1080"/>
      <Representation id="v720" bandwidth="2000000" height="720"/>
    </AdaptationSet>
    <AdaptationSet mimeType="audio/mp4">
      <Representation id="a1" bandwidth="128000">
        <SegmentTemplate initialization="a/init.mp4" media="a/$Time$.m4s" timescale="10">
          <SegmentTimeline><S t="0" d="40" r="1"/><S d="20"/></SegmentTimeline>
        </SegmentTemplate>
      </Representation>
    </AdaptationSet>
    <AdaptationSet contentType="text" mimeType="text/vtt"><Representation id="sub" bandwidth="1"/></AdaptationSet>
  </Period>
</MPD>`;

describe('parseIsoDuration', () => {
  it('convertit les durées ISO 8601', () => {
    expect(parseIsoDuration('PT1H2M3.5S')).toBe(3723.5);
    expect(parseIsoDuration('PT10S')).toBe(10);
    expect(parseIsoDuration(null)).toBeNull();
  });
});

describe('parseDash', () => {
  it('lit représentations et segments (SegmentTemplate $Number$ et $Time$)', () => {
    const m = parse(TEMPLATE);
    expect(m.duration).toBe(10);
    expect(m.live).toBe(false);
    expect(m.drm).toBe(false);
    expect(m.video.map((r) => [r.id, r.height])).toEqual([
      ['v1080', 1080],
      ['v720', 720],
    ]);
    expect(m.video[1].segments.map((s) => s.url)).toEqual([
      'https://a.com/v/v720/init.mp4',
      'https://a.com/v/v720/seg-001.m4s',
      'https://a.com/v/v720/seg-002.m4s',
      'https://a.com/v/v720/seg-003.m4s',
    ]);
    expect(m.audio[0].segments.map((s) => s.url)).toEqual([
      'https://a.com/v/a/init.mp4',
      'https://a.com/v/a/0.m4s',
      'https://a.com/v/a/40.m4s',
      'https://a.com/v/a/80.m4s',
    ]);
  });
  it('gère BaseURL (fichier unique), DRM et direct', () => {
    const m = parse(`<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="dynamic"><Period>
      <AdaptationSet mimeType="video/mp4">
        <ContentProtection schemeIdUri="urn:uuid:edef8ba9"/>
        <Representation id="1" bandwidth="1" height="480"><BaseURL>https://cdn.b.com/v.mp4</BaseURL><SegmentBase/></Representation>
      </AdaptationSet></Period></MPD>`);
    expect(m.live).toBe(true);
    expect(m.drm).toBe(true);
    expect(m.video[0].segments).toEqual([{ url: 'https://cdn.b.com/v.mp4' }]);
  });
});
