/* Вход через OpenRouter: OAuth с PKCE, без бэкенда и без секретов.
   Пользователь разрешает доступ на openrouter.ai, возвращается на эту страницу,
   а мы меняем одноразовый код на API-ключ и храним его только в браузере. */

const VERIFIER_KEY = 'reactor.openrouter.verifier';

/** Модель по умолчанию после входа — бесплатная (:free не тратит деньги). */
export const OPENROUTER_FREE_MODEL = 'deepseek/deepseek-chat-v3-0324:free';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomVerifier(length = 64): string {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => charset[b % charset.length]).join('');
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return toBase64Url(new Uint8Array(digest));
}

const callbackUrl = () => `${location.origin}${location.pathname}`;

const pendingCode = () => new URLSearchParams(location.search).get('code') || '';

function dropCodeFromUrl() {
  try {
    const url = new URL(location.href);
    url.searchParams.delete('code');
    url.hash = '';
    history.replaceState({}, '', url.toString());
  } catch {
    /* адрес не изменить — не страшно */
  }
}

function loadVerifier(): string {
  try {
    return sessionStorage.getItem(VERIFIER_KEY) || '';
  } catch {
    return '';
  }
}

function saveVerifier(verifier: string) {
  try {
    sessionStorage.setItem(VERIFIER_KEY, verifier);
  } catch {
    /* приватный режим может запрещать sessionStorage */
  }
}

function clearVerifier() {
  try {
    sessionStorage.removeItem(VERIFIER_KEY);
  } catch {
    /* ignore */
  }
}

/** Пришли ли мы обратно с кодом от OpenRouter. */
export function openRouterPending(): boolean {
  return !!pendingCode() && !!loadVerifier();
}

/** Адрес страницы разрешения OpenRouter. Переход делает вызывающий код. */
export async function openRouterLoginUrl(): Promise<string> {
  if (!/^https?:$/.test(location.protocol)) {
    throw new Error(
      'Вход через OpenRouter работает на опубликованном сайте по https. В экспортированном HTML вставьте ключ вручную.'
    );
  }
  if (!crypto?.subtle) {
    throw new Error('Браузер не поддерживает вход через OpenRouter. Вставьте ключ вручную.');
  }
  const verifier = randomVerifier();
  saveVerifier(verifier);
  const codeChallenge = await challengeFor(verifier);
  const params = new URLSearchParams({
    callback_url: callbackUrl(),
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  return `https://openrouter.ai/auth?${params.toString()}`;
}

/** Меняет код из адреса на API-ключ и убирает код из адресной строки. */
export async function openRouterFinishLogin(): Promise<string> {
  const code = pendingCode();
  const verifier = loadVerifier();
  dropCodeFromUrl();
  if (!code) throw new Error('OpenRouter не вернул код. Попробуйте войти ещё раз.');
  if (!verifier) {
    throw new Error('Страница перезагружалась — вход не завершён. Нажмите «Войти через OpenRouter» ещё раз.');
  }
  const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
  });
  const bodyText = await res.text();
  if (!res.ok) {
    let message = '';
    try {
      const json = JSON.parse(bodyText) as { error?: { message?: string } | string };
      message = typeof json.error === 'string' ? json.error : json.error?.message ?? '';
    } catch {
      /* тело не JSON */
    }
    if (/invalid code|already/i.test(message)) {
      throw new Error('Код входа уже использован или устарел. Нажмите «Войти через OpenRouter» ещё раз.');
    }
    throw new Error(message ? `OpenRouter: ${message}` : `OpenRouter не выдал ключ (${res.status}).`);
  }
  let key = '';
  try {
    key = String((JSON.parse(bodyText) as { key?: unknown }).key ?? '');
  } catch {
    /* ignore */
  }
  clearVerifier();
  if (!key) throw new Error('OpenRouter вернул пустой ключ. Попробуйте войти ещё раз.');
  return key;
}
