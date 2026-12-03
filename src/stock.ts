/** Бесплатные стоковые фото без ключа: Openverse (WordPress) и Викисклад. */

export type StockPhoto = {
  id: string;
  title: string;
  creator: string;
  thumb: string;
  url: string;
  source: string;
  pageUrl: string;
};

type OpenverseResult = {
  id?: string;
  title?: string;
  creator?: string;
  url?: string;
  thumbnail?: string;
  foreign_landing_url?: string;
};

type WikimediaResult = {
  title?: string;
  imageinfo?: { url?: string; thumburl?: string; descriptionurl?: string; user?: string }[];
};

const TIMEOUT = 15000;

const text = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function fromOpenverse(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<StockPhoto[]> {
  const url =
    'https://api.openverse.org/v1/images/?' +
    `q=${encodeURIComponent(query)}&page_size=${limit}&license_type=all&mature=false`;
  const json = await getJson<{ results?: OpenverseResult[] }>(url, signal);
  return (json.results ?? []).flatMap((r, i) => {
    const full = text(r.url);
    if (!full) return [];
    return [
      {
        id: `ov-${text(r.id) || i}`,
        title: text(r.title) || query,
        creator: text(r.creator),
        thumb: text(r.thumbnail) || full,
        url: full,
        source: 'Openverse',
        pageUrl: text(r.foreign_landing_url) || full,
      },
    ];
  });
}

async function fromWikimedia(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<StockPhoto[]> {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: String(limit),
    prop: 'imageinfo',
    iiprop: 'url|user',
    iiurlwidth: '1280',
  });
  const json = await getJson<{ query?: { pages?: Record<string, WikimediaResult> } }>(
    `https://commons.wikimedia.org/w/api.php?${params}`,
    signal
  );
  return Object.values(json.query?.pages ?? {}).flatMap((p, i) => {
    const info = p.imageinfo?.[0];
    const full = text(info?.url);
    if (!full || !/^https:\/\//.test(full)) return [];
    return [
      {
        id: `wm-${i}-${text(p.title)}`,
        title: text(p.title)
          .replace(/^File:/, '')
          .replace(/\.[a-z]+$/i, '')
          .replace(/_/g, ' '),
        creator: text(info?.user),
        thumb: text(info?.thumburl) || full,
        url: full,
        source: 'Викисклад',
        pageUrl: text(info?.descriptionurl) || full,
      },
    ];
  });
}

/** Ищет бесплатные фото: сначала Openverse, затем Викисклад. */
export async function searchStockPhotos(
  query: string,
  limit = 8,
  signal?: AbortSignal
): Promise<StockPhoto[]> {
  const q = query.trim();
  if (!q) return [];
  for (const provider of [fromOpenverse, fromWikimedia]) {
    try {
      const photos = await provider(q, limit, signal);
      if (photos.length) return photos.slice(0, limit);
    } catch {
      if (signal?.aborted) throw new Error('Поиск фото отменён.');
    }
  }
  throw new Error('Не удалось найти стоковые фото. Проверьте интернет и попробуйте другой запрос.');
}
