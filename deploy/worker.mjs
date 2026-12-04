/* ===== релей к One AI API Key =====
   api.oneaiapikey.com отвечает `Access-Control-Allow-Origin: https://oneaiapikey.com`,
   поэтому браузер блокирует прямые запросы. Здесь запрос просто пересылается: ключ
   приходит из браузера в заголовке Authorization, не сохраняется и не логируется. */
const ONEAI = 'https://api.oneaiapikey.com/v1';
const ONEAI_PATHS = new Set(['/oneai/models', '/oneai/chat/completions']);
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'authorization,content-type',
  'Access-Control-Max-Age': '86400',
};

async function oneai(request, url) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (!ONEAI_PATHS.has(url.pathname)) return new Response('Not found', { status: 404, headers: CORS });
  const headers = new Headers();
  const auth = request.headers.get('Authorization');
  if (auth) headers.set('Authorization', auth);
  headers.set('Content-Type', request.headers.get('Content-Type') || 'application/json');
  const upstream = await fetch(ONEAI + url.pathname.slice('/oneai'.length) + url.search, {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
  });
  const out = new Headers(upstream.headers);
  out.delete('content-encoding');
  out.delete('content-length');
  for (const [name, value] of Object.entries(CORS)) out.set(name, value);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/oneai' || url.pathname.startsWith('/oneai/')) {
      return oneai(request, url);
    }
    return env.ASSETS.fetch(request);
  },
};
