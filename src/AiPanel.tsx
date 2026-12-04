import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AI_PROVIDERS,
  askAi,
  describeAction,
  listModels,
  loadAiConfig,
  providerById,
  saveAiConfig,
  type AiAction,
  type AiConfig,
  type AiProviderId,
  type ChatMessage,
  type LiveModel,
} from './ai';
import {
  OPENROUTER_FREE_MODEL,
  openRouterFinishLogin,
  openRouterLoginUrl,
  openRouterPending,
} from './openrouter';
import type { SiteDoc } from './types';
import { BLOCK_LABELS, LOOKBOOK, STYLE_PRESETS, TEMPLATES } from './templates';
import { FONTS } from './fonts';

type Entry = ChatMessage & {
  plan?: string[];
  actions?: AiAction[];
  expanded?: string;
  status?: 'pending' | 'applied' | 'skipped';
  note?: string;
};

const QUICK = [
  'Хочу сайт для кофейни — предложи план',
  'Сделай тёмный лендинг для агентства',
  'Добавь страницу «О нас» с командой',
  'Сделай блоки чуть уже и с фоном',
];

export default function AiPanel({
  doc,
  onActions,
  onFocus,
}: {
  doc: SiteDoc;
  onActions: (actions: AiAction[]) => string | Promise<string>;
  onFocus?: (id: string) => void;
}) {
  const [config, setConfig] = useState<AiConfig>(loadAiConfig);
  const [setup, setSetup] = useState(() => !loadAiConfig().apiKey && providerById(loadAiConfig().provider).needsKey);
  const [messages, setMessages] = useState<Entry[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('');
  const [orBusy, setOrBusy] = useState(false);
  const [live, setLive] = useState<LiveModel[]>([]);
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [liveTick, setLiveTick] = useState(0);
  const chatRef = useRef<HTMLDivElement | null>(null);

  /** Сколько шагов уже применено или пропущено до сообщения с индексом index. */
  const doneSteps = (index: number) =>
    messages
      .slice(0, index)
      .filter((m) => m.role === 'assistant' && (m.status === 'applied' || m.status === 'skipped'))
      .length;

  const provider = useMemo(() => providerById(config.provider), [config.provider]);
  const ready = !provider.needsKey || !!config.apiKey.trim();

  // Живой список моделей ключа: OpenRouter, One AI API Key и свой прокси умеют GET /models.
  const listed =
    provider.id === 'openrouter' ||
    provider.id === 'oneaiapikey' ||
    (provider.id === 'custom' && !!config.baseUrl.trim());
  const modelOptions = live.length ? live.map((m) => m.id) : provider.models;

  useEffect(() => {
    if (!listed || (provider.needsKey && !config.apiKey.trim())) {
      setLive([]);
      return;
    }
    let alive = true;
    setLiveBusy(true);
    setLiveError('');
    listModels(config)
      .then((rows) => {
        if (!alive) return;
        setLive(rows);
        // Ключ работает: если сохранённая модель исчезла у провайдера, берём первую бесплатную.
        if (rows.length) {
          setConfig((prev) =>
            rows.some((m) => m.id === prev.model)
              ? prev
              : { ...prev, model: (rows.find((m) => m.free) ?? rows[0]).id }
          );
        }
      })
      .catch((e) => {
        if (alive) {
          setLive([]);
          setLiveError(e instanceof Error ? e.message : String(e));
        }
      })
      .finally(() => {
        if (alive) setLiveBusy(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed, config.provider, config.apiKey, config.baseUrl, liveTick]);

  useEffect(() => {
    saveAiConfig(config);
  }, [config]);

  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  // Вернулись со страницы разрешения OpenRouter — меняем код на ключ.
  useEffect(() => {
    if (!openRouterPending()) return;
    let alive = true;
    setSetup(true);
    setOrBusy(true);
    setStage('Вход через OpenRouter: получаю ключ…');
    openRouterFinishLogin()
      .then((key) => {
        if (!alive) return;
        setConfig((prev) => ({ ...prev, provider: 'openrouter', apiKey: key, model: OPENROUTER_FREE_MODEL }));
        setSetup(false);
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content:
              'Вход через OpenRouter выполнен — ключ сохранён только в этом браузере. Можно просить изменения: модели с суффиксом :free бесплатны.',
          },
        ]);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!alive) return;
        setStage('');
        setOrBusy(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = (next: Partial<AiConfig>) => setConfig((prev) => ({ ...prev, ...next }));

  const loginOpenRouter = async () => {
    setError('');
    setOrBusy(true);
    try {
      const url = await openRouterLoginUrl();
      location.assign(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setOrBusy(false);
    }
  };

  // Кнопка входа в шапке: сразу ведёт на OpenRouter, а ошибку показывает в настройках.
  const quickLogin = async () => {
    setSetup(true);
    await loginOpenRouter();
  };

  const chooseProvider = (id: AiProviderId) => {
    const p = providerById(id);
    setError('');
    setConfig((prev) => ({
      ...prev,
      provider: id,
      model: p.models[0],
      baseUrl: id === 'custom' ? prev.baseUrl : '',
    }));
  };

  const send = async (text: string) => {
    const prompt = text.trim();
    if (!prompt || busy) return;
    setError('');
    setInput('');
    const history: ChatMessage[] = messages
      .filter((m) => m.content)
      .map((m) => ({
        role: m.role,
        content:
          m.plan && m.plan.length
            ? `${m.content}\nПлан: ${m.plan.map((s, i) => `${i + 1}. ${s}`).join('; ')}`
            : m.content,
      }));
    setMessages((prev) => [
      ...prev.map((m) => (m.status === 'pending' ? { ...m, status: 'skipped' as const } : m)),
      { role: 'user', content: prompt },
    ]);
    setBusy(true);
    try {
      const result = await askAi(config, doc, history, prompt, undefined, setStage);
      const actions = result.actions;
      if (actions.length && !config.stepMode) {
        const note = await onActions(actions);
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: result.reply || 'Готово — применил шаг.',
            plan: result.plan,
            actions,
            expanded: result.expanded,
            status: 'applied',
            note: note || undefined,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content:
              result.reply ||
              (actions.length ? 'Проверьте шаг и примените его.' : 'Не понял задачу. Сформулируйте иначе.'),
            plan: result.plan,
            actions,
            expanded: result.expanded,
            status: actions.length ? 'pending' : undefined,
          },
        ]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStage('');
      setBusy(false);
    }
  };

  const applyEntry = async (index: number) => {
    const entry = messages[index];
    if (!entry?.actions?.length) return;
    const note = await onActions(entry.actions);
    setMessages((prev) =>
      prev.map((m, i) =>
        i === index ? { ...m, status: 'applied', note: note || 'Готово' } : m
      )
    );
  };

  const skipEntry = (index: number) => {
    setMessages((prev) =>
      prev.map((m, i) => (i === index ? { ...m, status: 'skipped' } : m))
    );
  };

  return (
    <div className="ai-panel">
      <div className="ai-head">
        <div className="ai-title">
          <span className="ai-mark">✦</span>
          <span>ИИ-ассистент</span>
        </div>
        {config.apiKey ? (
          <button
            className="ai-signed"
            title="Ключ сохранён в этом браузере — нажмите, чтобы сменить его"
            onClick={() => setSetup(true)}
          >
            ✓ Вход выполнен
          </button>
        ) : (
          <button
            className="btn primary ai-login"
            title="Вход через OpenRouter в один клик — ключ придёт сам"
            onClick={() => void quickLogin()}
            disabled={orBusy}
          >
            {orBusy ? 'Открываю…' : 'Войти через OpenRouter'}
          </button>
        )}
        <button
          className="mini"
          title="Настройки подключения"
          onClick={() => setSetup((v) => !v)}
        >
          ⚙
        </button>
      </div>

      {error && (
        <div className="ai-error">
          <strong>Не получилось.</strong> {error}
        </div>
      )}

      {setup && (
        <div className="ai-setup">
          <p className="panel-lead">
            Подключите бесплатную модель или свой ключ. Ключ хранится только в этом браузере и уходит напрямую
            выбранному провайдеру.
          </p>
          <div className="ai-providers">
            {AI_PROVIDERS.map((p) => (
              <button
                key={p.id}
                className={`ai-provider ${config.provider === p.id ? 'active' : ''}`}
                onClick={() => chooseProvider(p.id)}
              >
                <span className="ai-provider-name">{p.name}</span>
                <span className={`ai-badge ${p.free ? 'free' : ''}`}>{p.badge}</span>
                <span className="ai-provider-tag">{p.tagline}</span>
              </button>
            ))}
          </div>
          <p className="hint">{provider.hint}</p>
          {config.provider === 'openrouter' && (
            <>
              <button className="btn primary wide" onClick={() => void loginOpenRouter()} disabled={orBusy}>
                {orBusy && !ready ? 'Завершаю вход…' : 'Войти через OpenRouter'}
              </button>
              <p className="hint">
                Один клик: OpenRouter попросит разрешение и вернёт вас сюда, а ключ сохранится в браузере. Нужен
                опубликованный сайт по https — в скачанном HTML вставьте ключ вручную. Эта же кнопка всегда есть
                в шапке панели.
              </p>
            </>
          )}
          {provider.needsKey && (
            <label className="fld">
              <span>
                {config.provider === 'openrouter' ? 'или вставьте API-ключ вручную' : `API-ключ ${provider.name}`}
              </span>
              <input
                type="password"
                value={config.apiKey}
                placeholder="sk-..."
                autoComplete="off"
                onChange={(e) => patch({ apiKey: e.target.value })}
              />
            </label>
          )}
          {provider.keyUrl && (
            <a className="ai-link" href={provider.keyUrl} target="_blank" rel="noopener noreferrer">
              Получить ключ {provider.name} →
            </a>
          )}
          {config.provider === 'custom' ? (
            <>
              <label className="fld">
                <span>Базовый URL (OpenAI-совместимый)</span>
                <input
                  value={config.baseUrl}
                  placeholder="https://my-proxy.example.com/v1"
                  onChange={(e) => patch({ baseUrl: e.target.value })}
                />
              </label>
              <label className="fld">
                <span>Модель</span>
                <input value={config.model} onChange={(e) => patch({ model: e.target.value })} />
              </label>
            </>
          ) : (
            <>
              <label className="fld">
                <span>Модель</span>
                <input
                  list="ai-models"
                  value={config.model}
                  onChange={(e) => patch({ model: e.target.value })}
                />
                <datalist id="ai-models">
                  {modelOptions.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </label>
              {listed && (
                <>
                  <button
                    className="mini"
                    title="Запросить у провайдера модели этого ключа"
                    onClick={() => setLiveTick((t) => t + 1)}
                    disabled={liveBusy}
                  >
                    {liveBusy ? '…' : '↻'} Список моделей
                  </button>
                  <p className={`hint ${liveError ? 'ai-keyerr' : ''}`}>
                    {liveBusy
                      ? 'Проверяю ключ у провайдера…'
                      : liveError
                        ? `⚠ Ключ не принят. ${liveError}`
                        : live.length
                          ? `✓ Ключ работает: моделей ${live.length}, бесплатных ${live.filter((m) => m.free).length}`
                          : ''}
                  </p>
                </>
              )}
            </>
          )}
          <label className="ai-check">
            <input
              type="checkbox"
              checked={config.stepMode}
              onChange={(e) => patch({ stepMode: e.target.checked })}
            />
            <span>Спрашивать перед каждым шагом</span>
          </label>
          <button className="btn primary wide" onClick={() => setSetup(false)} disabled={!ready}>
            {ready ? 'Готово' : 'Введите ключ'}
          </button>
          <p className="hint">
            Если браузер блокирует запрос (CORS), используйте Pollinations или свой прокси. Ключ не отправляется
            никуда, кроме выбранного API.
          </p>
        </div>
      )}

      {!setup && (
        <>
          <div className="ai-status">
            <span className={`ai-dot ${ready ? 'ok' : ''}`} />
            <span className="ai-status-name">
              {provider.name} · {config.model}
            </span>
            <span className="ai-twopass" title="Запрос сначала расширяется, а затем повторно уходит в новую сессию модели">
              2 прохода
            </span>
            <button
              className={`ai-mode ${config.stepMode ? 'on' : ''}`}
              title="Ассистент предлагает шаг, а вы применяете его сами"
              onClick={() => patch({ stepMode: !config.stepMode })}
            >
              {config.stepMode ? 'пошагово' : 'сразу всё'}
            </button>
            <button className="mini" title="Сменить модель" onClick={() => setSetup(true)}>
              ⚙
            </button>
          </div>

          <div className="ai-chat" ref={chatRef}>
            {messages.length === 0 && (
              <div className="ai-empty">
                <p>
                  Ассистент сначала предложит план и покажет один шаг с понятным описанием. Вы проверяете его и
                  нажимаете «Применить шаг» — только тогда сайт изменится. Всё отменяется через Ctrl+Z.
                </p>
                <p className="ai-library">
                  Библиотека: блоков {Object.keys(BLOCK_LABELS).length} · шаблонов {TEMPLATES.length} · подборок{' '}
                  {LOOKBOOK.length} · стилей {STYLE_PRESETS.length} · шрифтов {FONTS.length}
                </p>
                <div className="ai-quick">
                  {QUICK.map((q) => (
                    <button key={q} onClick={() => void send(q)} disabled={busy || !ready}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`ai-msg ${m.role}`}>
                <div className="ai-bubble">{m.content}</div>
                {m.role === 'assistant' && m.expanded && (
                  <details className="ai-expanded">
                    <summary>Как я понял запрос</summary>
                    <p>{m.expanded}</p>
                  </details>
                )}
                {m.role === 'assistant' && m.plan && m.plan.length > 1 && (
                  <ol className="ai-plan">
                    {m.plan.map((step, j) => {
                      const done = doneSteps(i);
                      return (
                        <li key={j} className={j < done ? 'done' : j === done ? 'now' : ''}>
                          {step}
                        </li>
                      );
                    })}
                  </ol>
                )}
                {m.role === 'assistant' && !!m.actions?.length && (
                  <div className={`ai-step ${m.status ?? 'pending'}`}>
                    <div className="ai-step-head">
                      {m.status === 'applied'
                        ? 'Шаг применён'
                        : m.status === 'skipped'
                          ? 'Шаг пропущен'
                          : 'Предлагаю шаг — проверьте'}
                    </div>
                    <ul className="ai-step-list">
                      {m.actions.map((action, k) => (
                        <li key={k}>
                          <span>{describeAction(action, doc)}</span>
                          {onFocus && typeof action.id === 'string' && action.id && (
                            <button
                              className="mini"
                              title="Показать блок на сайте"
                              onClick={() => onFocus(action.id as string)}
                            >
                              ◎
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                    {m.status === 'pending' || !m.status ? (
                      <div className="ai-step-btns">
                        <button className="btn primary sm" onClick={() => void applyEntry(i)}>
                          Применить шаг
                        </button>
                        <button className="btn ghost sm" onClick={() => skipEntry(i)}>
                          Пропустить
                        </button>
                      </div>
                    ) : m.status === 'applied' && i === messages.length - 1 ? (
                      <button
                        className="ai-continue"
                        onClick={() => void send('Продолжай план — следующий шаг.')}
                        disabled={busy}
                      >
                        Продолжить →
                      </button>
                    ) : null}
                    {m.note && <span className="ai-note">Применено: {m.note}</span>}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="ai-msg assistant">
                <div className="ai-bubble thinking">{stage || 'Думаю…'}</div>
              </div>
            )}
          </div>

          <div className="ai-composer">
            <textarea
              rows={2}
              value={input}
              placeholder="Например: хочу сайт для кофейни — что предложишь?"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send(input);
                }
              }}
            />
            <button
              className="btn primary"
              disabled={busy || !input.trim() || !ready}
              onClick={() => void send(input)}
            >
              {busy ? '…' : 'Отправить'}
            </button>
          </div>
          <p className="hint">
            {provider.id === 'pollinations'
              ? 'Pollinations работает без ключа, но отвечает медленнее. Каждое сообщение — два запроса (расширение и шаг), поэтому бесплатный лимит расходуется быстрее.'
              : 'Запросы идут напрямую выбранному провайдеру из вашего браузера. Каждое сообщение — два запроса (расширение и шаг).'}
          </p>
        </>
      )}
    </div>
  );
}
