import type { Segment } from './hls';

export interface DashRepresentation {
  id: string;
  bandwidth: number;
  height: number | null;
  segments: Segment[];
}

export interface DashManifest {
  duration: number | null;
  live: boolean;
  drm: boolean;
  /** Triées du plus haut débit au plus bas. */
  video: DashRepresentation[];
  audio: DashRepresentation[];
}

const children = (el: Element | null | undefined, name: string) =>
  el ? [...el.children].filter((c) => c.localName === name) : [];
const child = (el: Element | null | undefined, name: string) => children(el, name)[0] ?? null;

/** « PT1H2M3.5S » → secondes. */
export function parseIsoDuration(value: string | null): number | null {
  const m = value && /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/.exec(value);
  if (!m) return null;
  const [d, h, min, s] = m.slice(1).map((v) => Number(v ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

function baseUrl(el: Element | null, parent: string): string {
  const base = child(el, 'BaseURL')?.textContent?.trim();
  return base ? new URL(base, parent).href : parent;
}

/** Remplit $RepresentationID$, $Number%05d$, $Time$, $Bandwidth$. */
function fillTemplate(template: string, values: Record<string, string | number>): string {
  return template
    .replace(
      /\$(RepresentationID|Number|Time|Bandwidth)(?:%0(\d+)d)?\$/g,
      (_, name: string, width?: string) => String(values[name]).padStart(Number(width ?? 0), '0'),
    )
    .replace(/\$\$/g, '$');
}

function representationSegments(
  rep: Element,
  set: Element,
  period: Element,
  base: string,
  duration: number | null,
): Segment[] {
  const id = rep.getAttribute('id') ?? '';
  const bandwidth = Number(rep.getAttribute('bandwidth') ?? 0);
  // Le SegmentTemplate le plus proche l'emporte ; ses attributs manquants viennent des parents.
  const templates = [rep, set, period]
    .map((e) => child(e, 'SegmentTemplate'))
    .filter((t) => t !== null);
  if (templates.length) {
    const get = (name: string) =>
      templates.map((t) => t.getAttribute(name)).find((v) => v !== null) ?? null;
    const timeline = templates.map((t) => child(t, 'SegmentTimeline')).find((t) => t !== null);
    const url = (template: string, number: number, time: number) =>
      new URL(
        fillTemplate(template, {
          RepresentationID: id,
          Bandwidth: bandwidth,
          Number: number,
          Time: time,
        }),
        base,
      ).href;
    const segments: Segment[] = [];
    const init = get('initialization');
    if (init) segments.push({ url: url(init, 0, 0) });
    const media = get('media');
    if (!media) return segments;
    const timescale = Number(get('timescale') ?? 1);
    let number = Number(get('startNumber') ?? 1);
    if (timeline) {
      let time = 0;
      const entries = children(timeline, 'S');
      entries.forEach((s, i) => {
        const t = s.getAttribute('t');
        if (t !== null) time = Number(t);
        const d = Number(s.getAttribute('d'));
        let repeat = Number(s.getAttribute('r') ?? 0);
        if (repeat < 0) {
          // r=-1 : répéter jusqu'au prochain S, ou jusqu'à la fin de la période.
          const end = Number(entries[i + 1]?.getAttribute('t') ?? (duration ?? 0) * timescale);
          repeat = Math.ceil((end - time) / d) - 1;
        }
        for (let k = 0; k <= repeat; k++) {
          segments.push({ url: url(media, number++, time) });
          time += d;
        }
      });
    } else {
      const d = Number(get('duration'));
      const count = d && duration ? Math.ceil((duration * timescale) / d) : 0;
      for (let i = 0; i < count; i++) segments.push({ url: url(media, number++, i * d) });
    }
    return segments;
  }
  const list = child(rep, 'SegmentList') ?? child(set, 'SegmentList');
  if (list) {
    const segments: Segment[] = [];
    const init = child(list, 'Initialization')?.getAttribute('sourceURL');
    if (init) segments.push({ url: new URL(init, base).href });
    for (const s of children(list, 'SegmentURL')) {
      segments.push({ url: new URL(s.getAttribute('media') ?? '', base).href });
    }
    return segments;
  }
  // SegmentBase ou simple BaseURL : la piste est un fichier unique.
  return [{ url: base }];
}

// shortcut: seule la première Period est lue ; à étendre si un site en a plusieurs.
export function parseDash(doc: Document, mpdUrl: string): DashManifest {
  const mpd = doc.documentElement;
  const period = child(mpd, 'Period');
  const duration = parseIsoDuration(
    period?.getAttribute('duration') ?? mpd.getAttribute('mediaPresentationDuration'),
  );
  const manifest: DashManifest = {
    duration,
    live: mpd.getAttribute('type') === 'dynamic',
    drm: [...doc.getElementsByTagName('*')].some((e) => e.localName === 'ContentProtection'),
    video: [],
    audio: [],
  };
  if (!period) return manifest;
  const periodBase = baseUrl(period, baseUrl(mpd, mpdUrl));
  for (const set of children(period, 'AdaptationSet')) {
    const setBase = baseUrl(set, periodBase);
    for (const rep of children(set, 'Representation')) {
      const mime = rep.getAttribute('mimeType') ?? set.getAttribute('mimeType') ?? '';
      const type = set.getAttribute('contentType') ?? mime.split('/')[0];
      if (type !== 'video' && type !== 'audio') continue;
      manifest[type].push({
        id: rep.getAttribute('id') ?? '',
        bandwidth: Number(rep.getAttribute('bandwidth') ?? 0),
        height: Number(rep.getAttribute('height') ?? set.getAttribute('height')) || null,
        segments: representationSegments(rep, set, period, baseUrl(rep, setBase), duration),
      });
    }
  }
  manifest.video.sort((a, b) => b.bandwidth - a.bandwidth);
  manifest.audio.sort((a, b) => b.bandwidth - a.bandwidth);
  return manifest;
}
