/** Morceau à télécharger ; `range` = octets [début, fin] inclus. */
export interface Segment {
  url: string;
  range?: [number, number];
}

export interface HlsVariant {
  url: string;
  bandwidth: number;
  height: number | null;
  audio: string | null;
}

export interface HlsMedia {
  segments: Segment[];
  duration: number;
  encrypted: boolean;
  /** Pas de EXT-X-ENDLIST. */
  live: boolean;
}

function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Attributs d'une ligne « #TAG:CLE=valeur,CLE2="valeur" ». */
export function parseAttributes(line: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const list = line.slice(line.indexOf(':') + 1);
  for (const m of list.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
    attrs[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return attrs;
}

/** « n@o » → [o, o+n-1] ; sans « @o », reprend après le morceau précédent. */
function parseByteRange(value: string, next: number): [number, number] {
  const [length, offset] = value.split('@').map(Number);
  const start = offset === undefined ? next : offset;
  return [start, start + length - 1];
}

/** Variantes d'une playlist maître, de la meilleure à la pire ; null si playlist média. */
export function parseHlsMaster(text: string, baseUrl: string): HlsVariant[] | null {
  const all = lines(text);
  const audio = new Map<string, string>();
  for (const line of all) {
    if (!line.startsWith('#EXT-X-MEDIA:')) continue;
    const a = parseAttributes(line);
    if (a.TYPE === 'AUDIO' && a.URI && (!audio.has(a['GROUP-ID']) || a.DEFAULT === 'YES')) {
      audio.set(a['GROUP-ID'], new URL(a.URI, baseUrl).href);
    }
  }
  const variants: HlsVariant[] = [];
  all.forEach((line, i) => {
    if (!line.startsWith('#EXT-X-STREAM-INF:')) return;
    const uri = all.slice(i + 1).find((l) => !l.startsWith('#'));
    if (!uri) return;
    const a = parseAttributes(line);
    variants.push({
      url: new URL(uri, baseUrl).href,
      bandwidth: Number(a.BANDWIDTH) || 0,
      height: Number(a.RESOLUTION?.split('x')[1]) || null,
      audio: (a.AUDIO && audio.get(a.AUDIO)) || null,
    });
  });
  if (!variants.length) return null;
  variants.sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || b.bandwidth - a.bandwidth);
  // Une seule entrée par hauteur (celle au plus haut débit) pour un menu lisible.
  return variants.filter((v, i) => !v.height || variants[i - 1]?.height !== v.height);
}

export function parseHlsMedia(text: string, baseUrl: string): HlsMedia {
  const segments: Segment[] = [];
  let duration = 0;
  let encrypted = false;
  let range: [number, number] | undefined;
  let next = 0;
  for (const line of lines(text)) {
    if (line.startsWith('#EXTINF:')) duration += parseFloat(line.slice(8)) || 0;
    else if (line.startsWith('#EXT-X-KEY:')) encrypted ||= parseAttributes(line).METHOD !== 'NONE';
    else if (line.startsWith('#EXT-X-BYTERANGE:')) range = parseByteRange(line.slice(17), next);
    else if (line.startsWith('#EXT-X-MAP:')) {
      const a = parseAttributes(line);
      const init: Segment = { url: new URL(a.URI, baseUrl).href };
      if (a.BYTERANGE) init.range = parseByteRange(a.BYTERANGE, 0);
      segments.push(init);
    } else if (!line.startsWith('#')) {
      segments.push(
        range ? { url: new URL(line, baseUrl).href, range } : { url: new URL(line, baseUrl).href },
      );
      if (range) next = range[1] + 1;
      range = undefined;
    }
  }
  return { segments, duration, encrypted, live: !text.includes('#EXT-X-ENDLIST') };
}
