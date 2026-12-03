import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildHtml } from './render';
import {
  BLOCK_LABELS,
  FONT_PAIRS,
  LOOKBOOK,
  PALETTES,
  STORAGE_KEY,
  STYLE_PRESETS,
  TEMPLATES,
  createBlock,
  createPage,
  docFromTemplate,
  emptyDoc,
  slugify,
  uid,
  type Template,
} from './templates';
import { CATEGORY_LABELS, FONTS, loadAllFonts } from './fonts';
import AiPanel from './AiPanel';
import StockPicker from './StockPicker';
import { searchStockPhotos, type StockPhoto } from './stock';
import { kindLabel, searchLibrary, type SearchHit } from './search';
import type { AiAction } from './ai';
import type { Block, BlockBox, BlockType, Msg, Page, SiteDoc } from './types';

/* --------------------------------- helpers -------------------------------- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function setPath(obj: any, path: string, value: unknown) {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (cur[k] === undefined || cur[k] === null) cur[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const pageOf = (d: SiteDoc): Page => d.pages.find((p) => p.id === d.current) ?? d.pages[0];

const LABELS: Record<string, string> = {
  brand: 'Название / логотип',
  links: 'Ссылки меню',
  cta: 'Кнопка',
  cta2: 'Вторая кнопка',
  kicker: 'Надзаголовок',
  title: 'Заголовок',
  subtitle: 'Подзаголовок',
  text: 'Текст',
  image: 'Фото (URL)',
  images: 'Фотографии',
  url: 'URL изображения',
  caption: 'Подпись',
  items: 'Элементы',
  icon: 'Иконка',
  label: 'Подпись',
  value: 'Значение',
  bullets: 'Пункты списка',
  reverse: 'Фото справа',
  quote: 'Цитата',
  author: 'Автор',
  role: 'Роль / компания',
  email: 'Почта',
  phone: 'Телефон',
  address: 'Адрес',
  plans: 'Тарифы',
  name: 'Название',
  price: 'Цена',
  period: 'Период',
  features: 'Что входит',
  featured: 'Выделить тариф',
  note: 'Копирайт',
};

const label = (key: string) => LABELS[key] ?? key;
const MULTILINE = new Set(['title', 'subtitle', 'text', 'quote', 'address']);

function normalizeDoc(raw: unknown): SiteDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<SiteDoc> & { blocks?: Block[] };
  if (!d.theme || typeof d.name !== 'string') return null;
  let pages: Page[] = Array.isArray(d.pages)
    ? d.pages.filter((p): p is Page => !!p && Array.isArray(p.blocks))
    : [];
  if (!pages.length) {
    if (!Array.isArray(d.blocks)) return null;
    pages = [{ id: uid(), name: 'Главная', slug: 'index', blocks: d.blocks }];
  }
  pages = pages.map((p, i) => ({
    id: p.id || uid(),
    name: p.name || `Страница ${i + 1}`,
    slug: p.slug || slugify(p.name) || `page-${i + 1}`,
    blocks: Array.isArray(p.blocks) ? p.blocks : [],
  }));
  const current = pages.some((p) => p.id === d.current) ? (d.current as string) : pages[0].id;
  return {
    name: d.name,
    theme: d.theme as SiteDoc['theme'],
    pages,
    current,
    templateId: typeof d.templateId === 'string' ? d.templateId : '',
  };
}

function loadInitial(): SiteDoc {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = normalizeDoc(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch {
    /* повреждённое сохранение — начинаем с пустой страницы */
  }
  return emptyDoc();
}

const DEVICES = [
  { id: 'desktop', label: 'Десктоп', width: 0 },
  { id: 'tablet', label: 'Планшет', width: 834 },
  { id: 'mobile', label: 'Телефон', width: 414 },
] as const;
type DeviceId = (typeof DEVICES)[number]['id'];

const GRID_TYPES: BlockType[] = ['features', 'gallery', 'stats', 'pricing', 'team', 'testimonials'];

const findBlock = (d: SiteDoc, id: string): Block | null => {
  for (const page of d.pages) {
    const block = page.blocks.find((b) => b.id === id);
    if (block) return block;
  }
  return null;
};

const uniqueSlug = (base: string, used: Set<string>): string => {
  let slug = base || 'page';
  let n = 2;
  while (used.has(slug)) slug = `${base}-${n++}`;
  return slug;
};

/* ---------------------------------- icons --------------------------------- */

const SVG = ({ children }: { children: ReactNode }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

const icons = {
  desktop: (
    <SVG>
      <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
      <path d="M9 20h6M12 16.5V20" />
    </SVG>
  ),
  tablet: (
    <SVG>
      <rect x="5" y="2.5" width="14" height="19" rx="2.2" />
      <path d="M11 18.5h2" />
    </SVG>
  ),
  mobile: (
    <SVG>
      <rect x="7" y="2" width="10" height="20" rx="2.4" />
      <path d="M11 18.8h2" />
    </SVG>
  ),
  undo: (
    <SVG>
      <path d="M4 9h9a5 5 0 0 1 0 10H8" />
      <path d="M8 5 4 9l4 4" />
    </SVG>
  ),
  redo: (
    <SVG>
      <path d="M20 9h-9a5 5 0 0 0 0 10h5" />
      <path d="m16 5 4 4-4 4" />
    </SVG>
  ),
  download: (
    <SVG>
      <path d="M12 3v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M4 20h16" />
    </SVG>
  ),
  up: (
    <SVG>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </SVG>
  ),
  down: (
    <SVG>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </SVG>
  ),
  copy: (
    <SVG>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 5.5A2.5 2.5 0 0 0 12.5 3H6a2 2 0 0 0-2 2v8.5A2.5 2.5 0 0 0 6.5 16" />
    </SVG>
  ),
  trash: (
    <SVG>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </SVG>
  ),
  plus: (
    <SVG>
      <path d="M12 5v14M5 12h14" />
    </SVG>
  ),
  panels: (
    <SVG>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </SVG>
  ),
  sliders: (
    <SVG>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </SVG>
  ),
  page: (
    <SVG>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
    </SVG>
  ),
};

/* -------------------------------- inspector -------------------------------- */

function Blank(value: unknown): unknown {
  if (typeof value === 'string') return '';
  if (typeof value === 'number') return 0;
  if (typeof value === 'boolean') return false;
  if (Array.isArray(value)) return [];
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = Blank(v);
    return out;
  }
  return '';
}

function Field({
  path,
  name,
  value,
  onChange,
}: {
  path: string;
  name: string;
  value: unknown;
  onChange: (path: string, value: unknown) => void;
}) {
  if (typeof value === 'string') {
    const long = MULTILINE.has(name);
    return (
      <label className="fld">
        <span>{label(name)}</span>
        {long ? (
          <textarea rows={3} value={value} onChange={(e) => onChange(path, e.target.value)} />
        ) : (
          <input value={value} onChange={(e) => onChange(path, e.target.value)} />
        )}
      </label>
    );
  }

  if (typeof value === 'number') {
    return (
      <label className="fld">
        <span>{label(name)}</span>
        <input
          type="number"
          value={value}
          onChange={(e) => onChange(path, Number(e.target.value) || 0)}
        />
      </label>
    );
  }

  if (typeof value === 'boolean') {
    return (
      <label className="fld check">
        <input type="checkbox" checked={value} onChange={(e) => onChange(path, e.target.checked)} />
        <span>{label(name)}</span>
      </label>
    );
  }

  if (Array.isArray(value)) {
    return (
      <div className="fld-group">
        <div className="fld-head">
          <span>{label(name)}</span>
          <button
            type="button"
            className="mini"
            title="Добавить"
            onClick={() => onChange(path, [...value, Blank(value[0] ?? '')])}
          >
            {icons.plus}
          </button>
        </div>
        {value.length === 0 && <p className="hint">Пока пусто</p>}
        {value.map((item, i) => (
          <div className="arr-item" key={i}>
            <button
              type="button"
              className="mini del"
              title="Удалить"
              onClick={() => onChange(path, value.filter((_, j) => j !== i))}
            >
              {icons.trash}
            </button>
            {typeof item === 'object' && item !== null ? (
              <div className="arr-body">
                {Object.entries(item as Record<string, unknown>).map(([k, v]) => (
                  <Field key={k} path={`${path}.${i}.${k}`} name={k} value={v} onChange={onChange} />
                ))}
              </div>
            ) : (
              <Field path={`${path}.${i}`} name={name} value={item} onChange={onChange} />
            )}
          </div>
        ))}
      </div>
    );
  }

  if (value && typeof value === 'object') {
    return (
      <div className="fld-group">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <Field key={k} path={`${path}.${k}`} name={k} value={v} onChange={onChange} />
        ))}
      </div>
    );
  }

  return null;
}

const numOrZero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function BoxInspector({
  block,
  onPatch,
  onReset,
}: {
  block: Block;
  onPatch: (path: string, value: unknown) => void;
  onReset: () => void;
}) {
  const box: BlockBox = block.box ?? {};
  const put = (patch: Partial<BlockBox>) => onPatch('box', { ...box, ...patch });
  const width = numOrZero(box.width) || 100;
  const maxw = numOrZero(box.maxw);
  const radius = numOrZero(box.radius);
  const minh = numOrZero(box.minh);
  const bg = box.bg || 'none';
  const isColor = /^#[0-9a-f]{3,8}$/i.test(bg);

  return (
    <div className="box-panel">
      <div className="insp-sub">
        <span>Форма и размер</span>
        {block.box && (
          <button type="button" className="mini" title="Сбросить оформление" onClick={onReset}>
            {icons.undo}
          </button>
        )}
      </div>

      <label className="range">
        <span>Ширина блока: {width}%</span>
        <input
          type="range"
          min={30}
          max={100}
          step={5}
          value={width}
          onChange={(e) => put({ width: Number(e.target.value) })}
        />
      </label>

      <div className="box-grid">
        <label className="fld">
          <span>Макс. ширина, px</span>
          <input
            type="number"
            min={0}
            step={20}
            value={maxw}
            placeholder="авто"
            onChange={(e) => put({ maxw: Number(e.target.value) || 0 })}
          />
        </label>
        <label className="fld">
          <span>Мин. высота, px</span>
          <input
            type="number"
            min={0}
            step={20}
            value={minh}
            placeholder="авто"
            onChange={(e) => put({ minh: Number(e.target.value) || 0 })}
          />
        </label>
      </div>

      <label className="range">
        <span>Скругление углов: {radius}px</span>
        <input
          type="range"
          min={0}
          max={64}
          value={radius}
          onChange={(e) => put({ radius: Number(e.target.value) })}
        />
      </label>

      <div className="box-row">
        <span>Прижать</span>
        <div className="seg mini-seg">
          {(['left', 'center', 'right'] as const).map((a) => (
            <button
              key={a}
              className={(box.align || 'center') === a ? 'active' : ''}
              title={a === 'left' ? 'Слева' : a === 'right' ? 'Справа' : 'По центру'}
              onClick={() => put({ align: a })}
            >
              {a === 'left' ? '◧' : a === 'right' ? '◨' : '▣'}
            </button>
          ))}
        </div>
      </div>

      <div className="box-row">
        <span>Фон блока</span>
        <div className="seg mini-seg wide-seg">
          {[
            ['none', 'Нет'],
            ['surface', 'Панель'],
            ['accent', 'Акцент'],
          ].map(([key, text]) => (
            <button
              key={key}
              className={bg === key ? 'active' : ''}
              onClick={() => put({ bg: key })}
            >
              {text}
            </button>
          ))}
          <label className={`color-dot ${isColor ? 'active' : ''}`} title="Свой цвет">
            <input
              type="color"
              value={isColor ? bg : '#ffffff'}
              onChange={(e) => put({ bg: e.target.value })}
            />
          </label>
        </div>
      </div>

      <label className="fld check">
        <input type="checkbox" checked={!!box.shadow} onChange={(e) => put({ shadow: e.target.checked })} />
        <span>Тень под блоком</span>
      </label>

      <div className="box-grid">
        <label className="fld">
          <span>Отступ сверху, px</span>
          <input
            type="number"
            min={0}
            step={8}
            value={numOrZero(box.padt)}
            placeholder="как в теме"
            onChange={(e) => put({ padt: Number(e.target.value) || 0 })}
          />
        </label>
        <label className="fld">
          <span>Отступ снизу, px</span>
          <input
            type="number"
            min={0}
            step={8}
            value={numOrZero(box.padb)}
            placeholder="как в теме"
            onChange={(e) => put({ padb: Number(e.target.value) || 0 })}
          />
        </label>
      </div>

      {GRID_TYPES.includes(block.type) && (
        <div className="box-row">
          <span>Колонок в сетке</span>
          <div className="seg mini-seg wide-seg">
            {[0, 2, 3, 4].map((n) => (
              <button
                key={n}
                className={(Number(block.cols) || 0) === n ? 'active' : ''}
                onClick={() => onPatch('cols', n)}
              >
                {n === 0 ? 'Авто' : n}
              </button>
            ))}
          </div>
        </div>
      )}

      {block.type === 'nav' && (
        <label className="fld check">
          <input
            type="checkbox"
            checked={block.showPages !== false}
            onChange={(e) => onPatch('showPages', e.target.checked)}
          />
          <span>Показывать страницы в меню</span>
        </label>
      )}
    </div>
  );
}

/* ---------------------------------- app ----------------------------------- */

export default function App() {
  const [doc, setDoc] = useState<SiteDoc>(loadInitial);
  const [rev, setRev] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceId>('desktop');
  const [tab, setTab] = useState<'pages' | 'templates' | 'blocks' | 'fonts' | 'style' | 'ai'>('templates');
  const [frameH, setFrameH] = useState(1100);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [saved, setSaved] = useState(true);
  const [drawer, setDrawer] = useState<'rail' | 'insp' | null>(null);
  const [welcome, setWelcome] = useState(true);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'site' | 'slides'>(() =>
    window.location.hash === '#slides' ? 'slides' : 'site',
  );
  const [slidesReady, setSlidesReady] = useState(() => window.location.hash === '#slides');
  const [slidesInfo, setSlidesInfo] = useState({ count: 0, status: 'Ожидание', busy: false, logged: false });

  const docRef = useRef(doc);
  docRef.current = doc;
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const slidesRef = useRef<HTMLIFrameElement | null>(null);
  const past = useRef<SiteDoc[]>([]);
  const future = useRef<SiteDoc[]>([]);
  const dragFrom = useRef(-1);
  const pageDragFrom = useRef(-1);
  const pendingFlash = useRef<string[]>([]);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    loadAllFonts();
  }, []);

  /* Режим презентаций живет в iframe и сообщает о своем состоянии сюда. */
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin) return;
      const data = event.data as
        | { source?: string; type?: string; count?: number; status?: string; busy?: boolean; logged?: boolean }
        | null;
      if (!data || data.source !== 'slidesai' || data.type !== 'state') return;
      setSlidesInfo({
        count: Number(data.count) || 0,
        status: typeof data.status === 'string' && data.status ? data.status : 'Ожидание',
        busy: !!data.busy,
        logged: !!data.logged,
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  /* Кнопки шапки управляют презентациями: PDF, PPTX, настройки. */
  const slidesAction = (action: 'pdf' | 'pptx' | 'settings' | 'new') => {
    slidesRef.current?.contentWindow?.postMessage({ source: 'reactor', action }, location.origin);
  };

  useEffect(() => {
    setSaved(false);
    const id = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(doc));
      } catch {
        /* переполнение хранилища не критично */
      }
      setSaved(true);
    }, 400);
    return () => clearTimeout(id);
  }, [doc]);

  const apply = (mutate: (d: SiteDoc) => void) => {
    const current = clone(docRef.current);
    const next = clone(docRef.current);
    mutate(next);
    past.current.push(current);
    if (past.current.length > 80) past.current.shift();
    future.current = [];
    setCanUndo(true);
    setCanRedo(false);
    setDoc(next);
    setRev((r) => r + 1);
  };

  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(clone(docRef.current));
    setDoc(prev);
    setSelected(null);
    setRev((r) => r + 1);
    setCanUndo(past.current.length > 0);
    setCanRedo(true);
  };

  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(clone(docRef.current));
    setDoc(next);
    setSelected(null);
    setRev((r) => r + 1);
    setCanUndo(true);
    setCanRedo(future.current.length > 0);
  };

  const html = useMemo(
    () => buildHtml(docRef.current, { editable: true, pageId: docRef.current.current }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rev]
  );

  const blocks = pageOf(doc).blocks;
  const selectedBlock = blocks.find((b) => b.id === selected) ?? null;
  const searchHits = useMemo(() => searchLibrary(query, doc), [query, doc]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const data = e.data as Msg;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'select') setSelected(data.id);
      if (data.type === 'height' && data.value > 0) {
        setFrameH(Math.min(Math.max(Math.round(data.value), 400), 20000));
      }
      if (data.type === 'edit') {
        setDoc((prev) => {
          const next = clone(prev);
          const block = pageOf(next).blocks.find((b) => b.id === data.id);
          if (!block) return prev;
          setPath(block, data.path, data.value);
          return next;
        });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'highlight', id: selected }, '*');
  }, [selected, rev]);

  const patchBlock = (path: string, value: unknown) => {
    if (!selectedBlock) return;
    apply((d) => {
      const block = pageOf(d).blocks.find((b) => b.id === selectedBlock.id);
      if (block) setPath(block, path, value);
    });
  };

  const patchTheme = (patch: Partial<SiteDoc['theme']>) => {
    apply((d) => {
      d.theme = { ...d.theme, ...patch };
    });
  };

  const selectBlock = (id: string | null) => {
    setSelected(id);
    if (id) iframeRef.current?.contentWindow?.postMessage({ type: 'scrollTo', id }, '*');
  };

  /** После перезагрузки превью подсвечивает изменённые ИИ блоки зелёным и прокручивает к первому. */
  const flashChanges = () => {
    const ids = pendingFlash.current;
    if (!ids.length) return;
    pendingFlash.current = [];
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    for (const id of ids) win.postMessage({ type: 'flash', id }, '*');
    setTimeout(() => {
      for (const id of ids) win.postMessage({ type: 'flash', id }, '*');
    }, 350);
    win.postMessage({ type: 'highlight', id: ids[0] }, '*');
    win.postMessage({ type: 'scrollTo', id: ids[0] }, '*');
  };

  const addBlock = (type: BlockType) => {
    const block = createBlock(type);
    apply((d) => {
      const list = pageOf(d).blocks;
      const idx = selected ? list.findIndex((b) => b.id === selected) : list.length - 1;
      list.splice(idx + 1, 0, block);
    });
    setSelected(block.id);
    setTab('blocks');
  };

  const moveBlock = (dir: -1 | 1) => {
    if (!selectedBlock) return;
    apply((d) => {
      const list = pageOf(d).blocks;
      const i = list.findIndex((b) => b.id === selectedBlock.id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
    });
  };

  const reorderBlocks = (from: number, to: number) => {
    if (from < 0 || to < 0 || from === to) return;
    apply((d) => {
      const list = pageOf(d).blocks;
      if (from >= list.length) return;
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
    });
  };

  const duplicateBlock = () => {
    if (!selectedBlock) return;
    const copy: Block = { ...clone(selectedBlock), id: uid() };
    apply((d) => {
      const list = pageOf(d).blocks;
      const i = list.findIndex((b) => b.id === selectedBlock.id);
      list.splice(i + 1, 0, copy);
    });
    setSelected(copy.id);
  };

  const deleteBlock = () => {
    if (!selectedBlock) return;
    apply((d) => {
      const page = pageOf(d);
      page.blocks = page.blocks.filter((b) => b.id !== selectedBlock.id);
    });
    setSelected(null);
  };

  /* --------------------------------- pages --------------------------------- */

  const switchPage = (id: string) => {
    if (id === docRef.current.current) return;
    setDoc((prev) => (prev.pages.some((p) => p.id === id) ? { ...prev, current: id } : prev));
    setSelected(null);
    setFrameH(1100);
    setRev((r) => r + 1);
  };

  const addPage = () => {
    const used = new Set(docRef.current.pages.map((p) => p.slug));
    let n = docRef.current.pages.length + 1;
    const slug = uniqueSlug(`page-${n}`, used);
    const page = createPage(`Страница ${n}`, slug, []);
    apply((d) => {
      d.pages.push(page);
      d.current = page.id;
    });
    setSelected(null);
    setFrameH(1100);
    setTab('pages');
  };

  const renamePage = (id: string, name: string) => {
    setDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => (p.id === id ? { ...p, name } : p)),
    }));
    setRev((r) => r + 1);
  };

  const duplicatePage = (id: string) => {
    const src = docRef.current.pages.find((p) => p.id === id);
    if (!src) return;
    const used = new Set(docRef.current.pages.map((p) => p.slug));
    const copy: Page = {
      ...clone(src),
      id: uid(),
      name: `${src.name} — копия`,
      slug: uniqueSlug(`${src.slug || 'page'}-2`, used),
      blocks: src.blocks.map((b) => ({ ...clone(b), id: uid() })),
    };
    apply((d) => {
      const i = d.pages.findIndex((p) => p.id === id);
      d.pages.splice(i + 1, 0, copy);
      d.current = copy.id;
    });
    setSelected(null);
  };

  const deletePage = (id: string) => {
    if (docRef.current.pages.length < 2) {
      window.alert('Должна остаться хотя бы одна страница.');
      return;
    }
    const page = docRef.current.pages.find((p) => p.id === id);
    if (!page) return;
    if (!window.confirm(`Удалить страницу «${page.name}»?`)) return;
    apply((d) => {
      d.pages = d.pages.filter((p) => p.id !== id);
      if (d.current === id) d.current = d.pages[0].id;
    });
    setSelected(null);
  };

  const reorderPages = (from: number, to: number) => {
    if (from < 0 || to < 0 || from === to) return;
    apply((d) => {
      if (from >= d.pages.length) return;
      const [moved] = d.pages.splice(from, 1);
      d.pages.splice(to, 0, moved);
    });
  };

  /* ------------------------------- AI actions ------------------------------ */

  const runAiActions = async (actions: AiAction[]): Promise<string> => {
    if (!actions.length) return 'Изменений нет';
    const log: string[] = [];
    const touched: string[] = [];
    let selectId: string | null = null;

    // Стоковые фото ищем заранее: внутри изменения документа сеть не вызвать.
    const picks = new Map<number, StockPhoto>();
    await Promise.all(
      actions.slice(0, 40).map(async (action, index) => {
        if (action.op !== 'set_image') return;
        const query = typeof action.query === 'string' ? action.query.trim() : '';
        if (!query) return;
        const block = findBlock(docRef.current, String(action.id ?? ''));
        if (!block || (typeof block.image !== 'string' && !Array.isArray(block.images))) return;
        try {
          const [photo] = await searchStockPhotos(query, 1);
          if (photo) picks.set(index, photo);
        } catch {
          /* без фото действие попадёт в отчёт */
        }
      })
    );

    apply((d) => {
      for (const [index, action] of actions.slice(0, 40).entries()) {
        const arg = typeof action.page === 'string' ? action.page : '';
        const page = d.pages.find((p) => p.id === arg || p.name === arg) ?? pageOf(d);
        switch (action.op) {
          case 'add_block': {
            const type = String(action.type ?? '') as BlockType;
            if (!(type in BLOCK_LABELS)) {
              log.push(`пропустил блок «${type}»`);
              break;
            }
            const block = createBlock(type);
            if (action.data && typeof action.data === 'object') {
              for (const [key, value] of Object.entries(action.data as Record<string, unknown>)) {
                if (key !== 'id' && key !== 'type') setPath(block, key, value);
              }
            }
            const after = typeof action.after === 'string' ? page.blocks.findIndex((b) => b.id === action.after) : -1;
            page.blocks.splice(after >= 0 ? after + 1 : page.blocks.length, 0, block);
            selectId = block.id;
            touched.push(block.id);
            log.push(`+ ${BLOCK_LABELS[type].name}`);
            break;
          }
          case 'update_block': {
            const block = findBlock(d, String(action.id ?? ''));
            const path = typeof action.path === 'string' ? action.path : '';
            if (!block || !path) break;
            setPath(block, path, action.value);
            touched.push(block.id);
            log.push(`${BLOCK_LABELS[block.type].name}: ${path}`);
            break;
          }
          case 'delete_block': {
            const id = String(action.id ?? '');
            for (const p of d.pages) p.blocks = p.blocks.filter((b) => b.id !== id);
            log.push('− блок');
            break;
          }
          case 'duplicate_block': {
            const id = String(action.id ?? '');
            for (const p of d.pages) {
              const i = p.blocks.findIndex((b) => b.id === id);
              if (i >= 0) {
                p.blocks.splice(i + 1, 0, { ...clone(p.blocks[i]), id: uid() });
                log.push('⧉ блок');
                break;
              }
            }
            break;
          }
          case 'move_block': {
            const block = findBlock(d, String(action.id ?? ''));
            if (!block) break;
            const owner = d.pages.find((p) => p.blocks.some((b) => b.id === block.id));
            if (!owner) break;
            const from = owner.blocks.findIndex((b) => b.id === block.id);
            const to = typeof action.to === 'number'
              ? action.to
              : from + (Number(action.dir) === -1 ? -1 : 1);
            if (to < 0 || to >= owner.blocks.length) break;
            const [moved] = owner.blocks.splice(from, 1);
            owner.blocks.splice(to, 0, moved);
            log.push('↑↓ блок');
            break;
          }
          case 'move_page': {
            const from = d.pages.findIndex((p) => p.id === action.id);
            if (from < 0) break;
            const to =
              typeof action.to === 'number'
                ? Math.trunc(action.to)
                : from + (Number(action.dir) === -1 ? -1 : 1);
            if (to < 0 || to >= d.pages.length || to === from) break;
            const [moved] = d.pages.splice(from, 1);
            d.pages.splice(to, 0, moved);
            log.push('порядок страниц');
            break;
          }
          case 'reset_box': {
            const block = findBlock(d, String(action.id ?? ''));
            if (!block) break;
            delete block.box;
            touched.push(block.id);
            log.push('форма блока сброшена');
            break;
          }
          case 'reset_project': {
            const fresh = emptyDoc();
            const name = String(action.name ?? '').trim();
            d.name = name || fresh.name;
            d.theme = fresh.theme;
            d.pages = fresh.pages;
            d.current = fresh.current;
            d.templateId = '';
            setSelected(null);
            log.push('начали заново');
            break;
          }
          case 'add_page': {
            const name = String(action.name ?? 'Новая страница').trim() || 'Новая страница';
            const used = new Set(d.pages.map((p) => p.slug));
            const pg = createPage(name, uniqueSlug(slugify(name) || `page-${d.pages.length + 1}`, used));
            d.pages.push(pg);
            d.current = pg.id;
            log.push(`+ страница «${name}»`);
            break;
          }
          case 'rename_page': {
            const pg = d.pages.find((p) => p.id === action.id);
            if (!pg) break;
            if (typeof action.name === 'string' && action.name.trim()) pg.name = action.name.trim();
            if (typeof action.slug === 'string' && action.slug.trim()) {
              const used = new Set(d.pages.filter((p) => p.id !== pg.id).map((p) => p.slug));
              pg.slug = uniqueSlug(slugify(action.slug) || pg.slug, used);
              log.push(`адрес /${pg.slug}`);
            }
            log.push(`страница «${pg.name}»`);
            break;
          }
          case 'duplicate_page': {
            const src = d.pages.find((p) => p.id === action.id);
            if (!src) break;
            const used = new Set(d.pages.map((p) => p.slug));
            const copy: Page = {
              ...clone(src),
              id: uid(),
              name: `${src.name} — копия`,
              slug: uniqueSlug(`${src.slug || 'page'}-2`, used),
              blocks: src.blocks.map((b) => ({ ...clone(b), id: uid() })),
            };
            const at = d.pages.findIndex((p) => p.id === src.id);
            d.pages.splice(at + 1, 0, copy);
            d.current = copy.id;
            log.push(`⧉ страница «${src.name}»`);
            break;
          }
          case 'rename_site': {
            const name = String(action.name ?? '').trim();
            if (!name) break;
            d.name = name.slice(0, 80);
            log.push(`сайт «${d.name}»`);
            break;
          }
          case 'delete_page': {
            if (d.pages.length < 2) break;
            const id = String(action.id ?? '');
            d.pages = d.pages.filter((p) => p.id !== id);
            if (!d.pages.some((p) => p.id === d.current)) d.current = d.pages[0].id;
            log.push('− страница');
            break;
          }
          case 'set_page': {
            const pg = d.pages.find((p) => p.id === action.id || p.name === action.id);
            if (pg) d.current = pg.id;
            break;
          }
          case 'set_theme': {
            const patch = action.patch;
            if (patch && typeof patch === 'object') {
              d.theme = { ...d.theme, ...(patch as Partial<SiteDoc['theme']>) };
              log.push('тема');
            }
            break;
          }
          case 'apply_style': {
            const style = STYLE_PRESETS.find((s) => s.id === action.id);
            if (!style) {
              log.push(`нет стиля «${String(action.id)}»`);
              break;
            }
            d.theme = { ...style.theme };
            log.push(`стиль «${style.name}»`);
            break;
          }
          case 'apply_palette': {
            const palette = PALETTES.find((p) => p.name === action.name);
            if (!palette) {
              log.push(`нет палитры «${String(action.name)}»`);
              break;
            }
            d.theme = {
              ...d.theme,
              bg: palette.bg,
              surface: palette.surface,
              text: palette.text,
              muted: palette.muted,
              accent: palette.accent,
              accentText: palette.accentText,
            };
            log.push(`палитра «${palette.name}»`);
            break;
          }
          case 'set_fonts': {
            const known = new Set(FONTS.map((f) => f.family));
            const heading = typeof action.heading === 'string' && known.has(action.heading) ? action.heading : '';
            const fontBody = typeof action.body === 'string' && known.has(action.body) ? action.body : '';
            if (!heading && !fontBody) {
              log.push('шрифт не из библиотеки');
              break;
            }
            d.theme = {
              ...d.theme,
              ...(heading ? { fontHeading: heading } : {}),
              ...(fontBody ? { fontBody } : {}),
            };
            log.push(`шрифты «${heading || d.theme.fontHeading} / ${fontBody || d.theme.fontBody}»`);
            break;
          }
          case 'apply_template': {
            const template = TEMPLATES.find((t) => t.id === action.id);
            if (!template) {
              log.push(`нет шаблона «${String(action.id)}»`);
              break;
            }
            const next = docFromTemplate(template);
            d.name = next.name;
            d.theme = next.theme;
            d.pages = next.pages;
            d.current = next.current;
            d.templateId = template.id;
            log.push(`шаблон «${template.name}»`);
            break;
          }
          case 'apply_look': {
            const look = LOOKBOOK.find((l) => l.id === action.id);
            const template = look ? TEMPLATES.find((t) => t.id === look.templateId) : null;
            if (!look || !template) {
              log.push(`нет подборки «${String(action.id)}»`);
              break;
            }
            const style = STYLE_PRESETS.find((s) => s.id === look.styleId);
            const next = docFromTemplate(template);
            d.name = next.name;
            d.theme = style ? { ...style.theme } : next.theme;
            d.pages = next.pages;
            d.current = next.current;
            d.templateId = template.id;
            log.push(`подборка «${look.name}»`);
            break;
          }
          case 'set_image': {
            const block = findBlock(d, String(action.id ?? ''));
            if (!block) {
              log.push('фото: нет блока');
              break;
            }
            const photo = picks.get(index);
            const manual = typeof action.url === 'string' ? action.url.trim() : '';
            const url = manual || photo?.url || '';
            const title = photo?.title || (typeof action.query === 'string' ? action.query : '');
            if (!url) {
              log.push(`фото «${title}» не нашлось`);
              break;
            }
            touched.push(block.id);
            if (Array.isArray(block.images)) {
              block.images = [
                ...(block.images as { url: string; caption: string }[]),
                { url, caption: title },
              ];
              log.push(`+ фото «${title}»`);
            } else if (typeof block.image === 'string') {
              block.image = url;
              log.push(`фото «${title}»`);
            } else {
              log.push('фото: блок без картинки');
            }
            break;
          }
          default:
            break;
        }
      }
    });
    if (selectId) setSelected(selectId);
    if (touched.length) {
      pendingFlash.current = touched.slice(0, 8);
      setSelected(touched[0]);
    }
    return log.slice(0, 8).join(' · ') || 'Готово';
  };

  /* -------------------------------- project -------------------------------- */

  const applyLook = (id: string) => {
    const look = LOOKBOOK.find((l) => l.id === id);
    if (!look) return;
    const template = TEMPLATES.find((t) => t.id === look.templateId);
    if (!template) return;
    const style = STYLE_PRESETS.find((s) => s.id === look.styleId);
    const dirty = docRef.current.pages.some((p) => p.blocks.length > 0);
    if (dirty && !window.confirm(`Заменить сайт подборкой «${look.name}»? Текущие страницы и правки пропадут.`)) {
      return;
    }
    const next = docFromTemplate(template);
    if (style) next.theme = { ...style.theme };
    past.current.push(clone(docRef.current));
    future.current = [];
    setCanUndo(true);
    setCanRedo(false);
    setDoc(next);
    setSelected(null);
    setRev((r) => r + 1);
    setDrawer(null);
    setQuery('');
  };

  const applyHit = (hit: SearchHit) => {
    if (hit.kind === 'block') addBlock(hit.id as BlockType);
    else if (hit.kind === 'template') {
      const template = TEMPLATES.find((t) => t.id === hit.id);
      if (template) useTemplate(template);
    } else if (hit.kind === 'look') applyLook(hit.id);
    else if (hit.kind === 'style') {
      const style = STYLE_PRESETS.find((s) => s.id === hit.id);
      if (style) apply((d) => { d.theme = { ...style.theme }; });
    } else if (hit.kind === 'palette') {
      const palette = PALETTES.find((p) => p.name === hit.id);
      if (palette) {
        patchTheme({
          bg: palette.bg,
          surface: palette.surface,
          text: palette.text,
          muted: palette.muted,
          accent: palette.accent,
          accentText: palette.accentText,
        });
      }
    } else if (hit.kind === 'font') patchTheme({ fontHeading: hit.id });
    else if (hit.kind === 'page') switchPage(hit.id);
    setQuery('');
  };

  const useTemplate = (t: Template) => {
    const dirty = docRef.current.pages.some((p) => p.blocks.length > 0);
    if (dirty && !window.confirm(`Заменить сайт шаблоном «${t.name}»? Текущие страницы и правки пропадут.`)) {
      return;
    }
    const next = docFromTemplate(t);
    past.current.push(clone(docRef.current));
    future.current = [];
    setCanUndo(true);
    setCanRedo(false);
    setDoc(next);
    setSelected(null);
    setRev((r) => r + 1);
    setDrawer(null);
  };

  const startBlank = () => {
    setDoc(emptyDoc());
    past.current = [];
    future.current = [];
    setCanUndo(false);
    setCanRedo(false);
    setSelected(null);
    setRev((r) => r + 1);
    setWelcome(false);
  };

  const openTemplates = () => {
    setTab('templates');
    setDrawer('rail');
    setWelcome(false);
  };

  const openBlocks = () => {
    setTab('blocks');
    setDrawer('rail');
  };

  const openPages = () => {
    setTab('pages');
    setDrawer('rail');
  };

  const openAi = () => {
    setTab('ai');
    setDrawer('rail');
    setWelcome(false);
  };

  const showSlides = () => {
    setWelcome(false);
    setSlidesReady(true);
    setMode('slides');
  };

  const resetProject = () => {
    if (!window.confirm('Очистить все страницы и начать заново с одной пустой страницы?')) return;
    setDoc(emptyDoc());
    past.current = [];
    future.current = [];
    setCanUndo(false);
    setCanRedo(false);
    setSelected(null);
    setRev((r) => r + 1);
  };

  const exportHtml = () => {
    const out = buildHtml(docRef.current, { editable: false });
    const blob = new Blob([out], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(doc.name || 'site').trim().toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '-').replace(/^-|-$/g, '') || 'site'}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && el.closest('input, textarea, select, [contenteditable="true"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape') {
        setWelcome(false);
        setDrawer(null);
        setQuery('');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        e.preventDefault();
        deleteBlock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, canUndo, canRedo]);

  const deviceWidth = DEVICES.find((d) => d.id === device)?.width ?? 0;
  const currentPage = pageOf(doc);
  const slugList = doc.pages.map((p, i) => `#/${p.slug || `page-${i + 1}`}`).join(', ');

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">
          <span className="logo-mark">⚛</span>
          <span className="logo-text">Реактор</span>
          <span className="beta">free</span>
        </div>

        <div className="seg modes" role="tablist" aria-label="Раздел">
          <button
            className={mode === 'site' ? 'active' : ''}
            role="tab"
            aria-selected={mode === 'site'}
            title="Конструктор сайтов"
            onClick={() => setMode('site')}
          >
            Сайты
          </button>
          <button
            className={mode === 'slides' ? 'active' : ''}
            role="tab"
            aria-selected={mode === 'slides'}
            title="Презентации на DeepSeek"
            onClick={showSlides}
          >
            Презентации
          </button>
        </div>

        {mode === 'site' && (
          <>
        <button className="icon-btn only-narrow" title="Страницы, шаблоны и блоки" onClick={() => setDrawer(drawer === 'rail' ? null : 'rail')}>
          {icons.panels}
        </button>

        <input
          className="docname"
          value={doc.name}
          aria-label="Название сайта"
          onChange={(e) => {
            const name = e.target.value;
            setDoc((prev) => ({ ...prev, name }));
          }}
        />

        <select
          className="page-select"
          value={currentPage.id}
          aria-label="Страница"
          title="Текущая страница"
          onChange={(e) => switchPage(e.target.value)}
        >
          {doc.pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <div className="spacer" />

        <div className="seg devices">
          {DEVICES.map((d) => (
            <button
              key={d.id}
              className={device === d.id ? 'active' : ''}
              title={d.label}
              onClick={() => {
                setDevice(d.id);
                setFrameH(1100);
              }}
            >
              {icons[d.id]}
            </button>
          ))}
        </div>

        <button className="icon-btn" title="Отменить (Ctrl+Z)" onClick={undo} disabled={!canUndo}>
          {icons.undo}
        </button>
        <button className="icon-btn" title="Повторить (Ctrl+Shift+Z)" onClick={redo} disabled={!canRedo}>
          {icons.redo}
        </button>

        <span className={`save-state ${saved ? '' : 'dirty'}`}>{saved ? 'Сохранено' : 'Сохраняем…'}</span>

        <button className="icon-btn" title="О редакторе" onClick={() => setWelcome(true)}>
          <span className="help-mark">?</span>
        </button>

        <button className="btn primary" onClick={exportHtml}>
          {icons.download}
          Скачать HTML
        </button>

        <button className="icon-btn only-narrow" title="Свойства блока" onClick={() => setDrawer(drawer === 'insp' ? null : 'insp')}>
          {icons.sliders}
        </button>
          </>
        )}

        {mode === 'slides' && (
          <>
            <span className="slides-state" title="Состояние презентаций">
              {slidesInfo.busy ? slidesInfo.status : slidesInfo.count ? `${slidesInfo.count} слайдов · ${slidesInfo.status}` : slidesInfo.status}
            </span>
            <div className="spacer" />
            <button
              className="btn ghost"
              onClick={() => slidesAction('pdf')}
              disabled={!slidesInfo.count}
              title="Сохранить презентацию в PDF"
            >
              PDF
            </button>
            <button
              className="btn ghost"
              onClick={() => slidesAction('pptx')}
              disabled={!slidesInfo.count}
              title="Скачать PowerPoint: текст и фигуры можно править"
            >
              PPTX
            </button>
            <button className="btn ghost" onClick={() => slidesAction('settings')} title="Ключ и модель ИИ">
              <span className="help-mark">⚙</span>
              Настройки
            </button>
            <a className="btn ghost" href="slides.html" target="_blank" rel="noopener noreferrer">
              Открыть отдельно
            </a>
          </>
        )}
      </header>

      <div className="body" hidden={mode !== 'site'}>
        <aside className={`rail ${drawer === 'rail' ? 'open' : ''}`}>
          <div className="rail-search">
            <input
              ref={searchRef}
              value={query}
              placeholder="Найти блок, шаблон, стиль, шрифт…  /"
              aria-label="Поиск по библиотеке"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchHits[0]) applyHit(searchHits[0]);
                if (e.key === 'Escape') setQuery('');
              }}
            />
            {query && (
              <button className="mini" title="Очистить поиск" onClick={() => setQuery('')}>
                ×
              </button>
            )}
          </div>
          <div className="tabs">
            <button className={tab === 'templates' ? 'active' : ''} onClick={() => setTab('templates')}>
              Шаблоны
            </button>
            <button className={tab === 'pages' ? 'active' : ''} onClick={() => setTab('pages')}>
              Страницы
            </button>
            <button className={tab === 'blocks' ? 'active' : ''} onClick={() => setTab('blocks')}>
              Блоки
            </button>
            <button className={tab === 'fonts' ? 'active' : ''} onClick={() => setTab('fonts')}>
              Шрифты
            </button>
            <button className={tab === 'style' ? 'active' : ''} onClick={() => setTab('style')}>
              Стиль
            </button>
            <button className={tab === 'ai' ? 'active' : ''} onClick={() => setTab('ai')}>
              ИИ
            </button>
          </div>

          <div className="panel">
            {query.trim() ? (
              <div className="search-results">
                <p className="panel-lead">
                  {searchHits.length > 0
                    ? 'Найдено в библиотеке. Нажмите, чтобы применить.'
                    : 'Ничего не нашлось. Попробуйте «кофейня», «цены», «тёмный», «минимализм» или «шрифт».'}
                </p>
                {searchHits.map((hit) => (
                  <button key={`${hit.kind}-${hit.id}`} className="hit" onClick={() => applyHit(hit)}>
                    <span className="hit-kind">{kindLabel(hit.kind)}</span>
                    <span className="hit-body">
                      <strong>{hit.title}</strong>
                      <em>{hit.hint}</em>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <>
            {tab === 'templates' && (
              <>
                <p className="panel-lead">
                  Кураторская подборка: проверенные сочетания шаблона и стиля. Их же использует ИИ, когда просите
                  «сделай красиво».
                </p>
                <div className="look-grid">
                  {LOOKBOOK.map((look) => {
                    const style = STYLE_PRESETS.find((s) => s.id === look.styleId);
                    const theme = style?.theme;
                    return (
                      <button
                        key={look.id}
                        className="look"
                        title={look.description}
                        onClick={() => applyLook(look.id)}
                      >
                        <span className="look-preview" style={{ background: theme?.bg, color: theme?.text }}>
                          <i style={{ background: theme?.accent }} />
                          <em style={{ fontFamily: `'${theme?.fontHeading ?? 'Inter'}', serif` }}>Aa</em>
                        </span>
                        <span className="look-name">{look.name}</span>
                        <span className="look-for">{look.bestFor}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="panel-head">
                  <span>Все шаблоны</span>
                  <span className="count">{TEMPLATES.length}</span>
                </div>
                <div className="tpl-grid">
                  {TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      className={`tpl ${doc.templateId === t.id ? 'active' : ''}`}
                      onClick={() => useTemplate(t)}
                    >
                      <div
                        className="tpl-preview"
                        style={{ background: t.theme.bg, color: t.theme.text }}
                      >
                        <span
                          className="tpl-brand"
                          style={{ fontFamily: `'${t.theme.fontHeading}', sans-serif` }}
                        >
                          {t.name}
                        </span>
                        <span className="tpl-line" style={{ background: t.theme.accent }} />
                        <span className="tpl-line short" style={{ background: t.theme.muted, opacity: 0.5 }} />
                        <span className="tpl-pill" style={{ background: t.theme.accent }} />
                        <span className="tpl-pill ghost" style={{ borderColor: t.theme.muted }} />
                        <span className="tpl-dots">
                          <i style={{ background: t.theme.accent }} />
                          <i style={{ background: t.theme.surface, border: `1px solid ${t.theme.muted}` }} />
                          <i style={{ background: t.theme.text, opacity: 0.75 }} />
                        </span>
                      </div>
                      <span className="tpl-name">{t.name}</span>
                      <span className="tpl-tags">{t.tags.join(' · ')}</span>
                    </button>
                  ))}
                </div>
                <button className="ghost-btn wide" onClick={resetProject}>
                  Очистить все страницы
                </button>
              </>
            )}

            {tab === 'pages' && (
              <>
                <p className="panel-lead">
                  У сайта может быть сколько угодно страниц. Меню в шапке подхватит их автоматически, а в экспорте
                  каждая страница получит свой адрес.
                </p>
                <div className="page-list">
                  {doc.pages.map((p, i) => (
                    <div
                      key={p.id}
                      className={`page-row ${p.id === currentPage.id ? 'active' : ''}`}
                      draggable
                      onDragStart={() => (pageDragFrom.current = i)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        reorderPages(pageDragFrom.current, i);
                        pageDragFrom.current = -1;
                      }}
                      onClick={() => switchPage(p.id)}
                    >
                      <span className="drag" title="Перетащите, чтобы изменить порядок">⠿</span>
                      <span className="page-idx">{i + 1}</span>
                      <input
                        className="page-name"
                        value={p.name}
                        aria-label="Название страницы"
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => renamePage(p.id, e.target.value)}
                      />
                      <div className="page-acts" onClick={(e) => e.stopPropagation()}>
                        <button className="mini" title="Дублировать страницу" onClick={() => duplicatePage(p.id)}>
                          {icons.copy}
                        </button>
                        <button className="mini del" title="Удалить страницу" onClick={() => deletePage(p.id)}>
                          {icons.trash}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <button className="btn primary wide" onClick={addPage}>
                  {icons.plus}
                  Новая страница
                </button>
                <p className="hint">
                  Адреса: {slugList}. Ссылки на страницы появятся в шапке сайта; порядок в списке — порядок в меню.
                </p>
              </>
            )}

            {tab === 'blocks' && (
              <>
                <div className="panel-head">
                  <span>Секции страницы «{currentPage.name}»</span>
                  <span className="count">{blocks.length}</span>
                </div>
                <div className="sec-list">
                  {blocks.map((b, i) => (
                    <div
                      key={b.id}
                      className={`sec-row ${selected === b.id ? 'active' : ''}`}
                      draggable
                      onDragStart={() => (dragFrom.current = i)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        reorderBlocks(dragFrom.current, i);
                        dragFrom.current = -1;
                      }}
                      onClick={() => selectBlock(b.id)}
                    >
                      <span className="drag" title="Перетащите, чтобы поменять порядок">⠿</span>
                      <span className="sec-icon">{BLOCK_LABELS[b.type].icon}</span>
                      <span className="sec-name">{BLOCK_LABELS[b.type].name}</span>
                      <span className="sec-idx">{i + 1}</span>
                      <button
                        className="mini del"
                        title="Удалить секцию"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected(b.id);
                          apply((d) => {
                            const page = pageOf(d);
                            page.blocks = page.blocks.filter((x) => x.id !== b.id);
                          });
                          if (selected === b.id) setSelected(null);
                        }}
                      >
                        {icons.trash}
                      </button>
                    </div>
                  ))}
                  {blocks.length === 0 && <p className="hint">На этой странице пока нет секций — добавьте первую.</p>}
                </div>
                <div className="panel-head">
                  <span>Добавить секцию</span>
                </div>
                <div className="block-list">
                  {(Object.keys(BLOCK_LABELS) as BlockType[]).map((type) => (
                    <button key={type} className="block-item" onClick={() => addBlock(type)}>
                      <span className="block-icon">{BLOCK_LABELS[type].icon}</span>
                      <span className="block-meta">
                        <strong>{BLOCK_LABELS[type].name}</strong>
                        <em>{BLOCK_LABELS[type].hint}</em>
                      </span>
                      <span className="block-add">{icons.plus}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {tab === 'ai' && <AiPanel doc={doc} onActions={runAiActions} onFocus={selectBlock} />}

            {tab === 'fonts' && (
              <>
                <p className="panel-lead">
                  {FONTS.length} семейств с поддержкой кириллицы. Сначала выберите шрифт заголовков, потом
                  основной текст.
                </p>
                {(['heading', 'body'] as const).map((slot) => (
                  <div className="font-slot" key={slot}>
                    <div className="slot-head">
                      <span>{slot === 'heading' ? 'Заголовки' : 'Основной текст'}</span>
                      <strong style={{ fontFamily: `'${doc.theme[slot === 'heading' ? 'fontHeading' : 'fontBody']}', serif` }}>
                        {doc.theme[slot === 'heading' ? 'fontHeading' : 'fontBody']}
                      </strong>
                    </div>
                    {(Object.keys(CATEGORY_LABELS) as (keyof typeof CATEGORY_LABELS)[]).map((cat) => (
                      <div key={cat} className="font-cat">
                        <span className="cat-name">{CATEGORY_LABELS[cat]}</span>
                        {FONTS.filter((f) => f.category === cat).map((f) => {
                          const active =
                            doc.theme[slot === 'heading' ? 'fontHeading' : 'fontBody'] === f.family;
                          return (
                            <button
                              key={f.family}
                              className={`font-item ${active ? 'active' : ''}`}
                              style={{ fontFamily: `'${f.family}', sans-serif` }}
                              onClick={() =>
                                patchTheme(slot === 'heading' ? { fontHeading: f.family } : { fontBody: f.family })
                              }
                            >
                              {f.family}
                              {active && <span className="tick">✓</span>}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}

            {tab === 'style' && (
              <>
                <p className="panel-lead">Готовые стили, палитры и пары шрифтов. Цвета можно подобрать вручную.</p>
                <div className="preset-grid">
                  {STYLE_PRESETS.map((s) => (
                    <button
                      key={s.id}
                      className="preset"
                      onClick={() => {
                        apply((d) => {
                          d.theme = { ...s.theme };
                        });
                      }}
                    >
                      <span
                        className="preset-preview"
                        style={{ background: s.theme.bg, color: s.theme.text }}
                      >
                        <i style={{ background: s.theme.accent }} />
                        <em style={{ fontFamily: `'${s.theme.fontHeading}', serif` }}>Aa</em>
                      </span>
                      <span className="preset-name">{s.name}</span>
                      <span className="preset-tags">{s.tags.slice(0, 2).join(' · ')}</span>
                    </button>
                  ))}
                </div>
                <div className="panel-head">
                  <span>Пары шрифтов</span>
                </div>
                <div className="pair-list">
                  {FONT_PAIRS.map((p) => (
                    <button
                      key={p.name}
                      className="pair"
                      onClick={() => patchTheme({ fontHeading: p.heading, fontBody: p.body })}
                    >
                      <span className="pair-name">{p.name}</span>
                      <span className="pair-fonts">
                        <em style={{ fontFamily: `'${p.heading}', serif` }}>{p.heading}</em>
                        <span style={{ fontFamily: `'${p.body}', sans-serif` }}>{p.body}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="panel-head">
                  <span>Палитры</span>
                  <span className="count">{PALETTES.length}</span>
                </div>
                <div className="palette-grid">
                  {PALETTES.map((p) => (
                    <button
                      key={p.name}
                      className="palette"
                      onClick={() =>
                        patchTheme({
                          bg: p.bg,
                          surface: p.surface,
                          text: p.text,
                          muted: p.muted,
                          accent: p.accent,
                          accentText: p.accentText,
                        })
                      }
                    >
                      <span className="swatches" style={{ background: p.bg }}>
                        <i style={{ background: p.accent }} />
                        <i style={{ background: p.text }} />
                        <i style={{ background: p.muted }} />
                      </span>
                      <span className="palette-name">{p.name}</span>
                    </button>
                  ))}
                </div>

                <div className="color-row">
                  <label>
                    <span>Акцент</span>
                    <input type="color" value={doc.theme.accent} onChange={(e) => patchTheme({ accent: e.target.value })} />
                  </label>
                  <label>
                    <span>Фон</span>
                    <input type="color" value={doc.theme.bg} onChange={(e) => patchTheme({ bg: e.target.value })} />
                  </label>
                  <label>
                    <span>Текст</span>
                    <input type="color" value={doc.theme.text} onChange={(e) => patchTheme({ text: e.target.value })} />
                  </label>
                </div>

                <label className="range">
                  <span>Скругление: {doc.theme.radius}px</span>
                  <input
                    type="range"
                    min={0}
                    max={36}
                    value={doc.theme.radius}
                    onChange={(e) => patchTheme({ radius: Number(e.target.value) })}
                  />
                </label>
                <label className="range">
                  <span>Ширина контента: {doc.theme.maxWidth}px</span>
                  <input
                    type="range"
                    min={880}
                    max={1400}
                    step={20}
                    value={doc.theme.maxWidth}
                    onChange={(e) => patchTheme({ maxWidth: Number(e.target.value) })}
                  />
                </label>
              </>
            )}
              </>
            )}
          </div>
        </aside>

        <div className="canvas-wrap">
          <button className="fab-tpl" onClick={openTemplates} title="Готовые шаблоны">
            <span>Шаблоны</span>
          </button>

          <main className="canvas">
            {blocks.length === 0 ? (
              <div className="stage empty-stage">
                <div className="empty-page">
                  <div className="empty-mark">◈</div>
                  <h2>Страница пуста</h2>
                  <p>
                    «{currentPage.name}» пока без секций. Добавьте первый блок — шапку, первый экран, галерею — или
                    возьмите готовый шаблон целиком. Размер и форму каждого блока можно задать справа.
                  </p>
                  <div className="empty-actions">
                    <button className="btn primary" onClick={openBlocks}>
                      {icons.plus}
                      Добавить блок
                    </button>
                    <button className="btn ghost" onClick={openPages}>
                      {icons.page}
                      Страницы
                    </button>
                    <button className="btn ghost" onClick={openTemplates}>
                      Смотреть шаблоны
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="stage">
                <div
                  className="frame"
                  style={deviceWidth ? { width: deviceWidth, maxWidth: '100%' } : { width: '100%' }}
                >
                  <div className="frame-bar">
                    <span className="dots">
                      <i style={{ background: '#ff5f57' }} />
                      <i style={{ background: '#febc2e' }} />
                      <i style={{ background: '#28c840' }} />
                    </span>
                    <span className="frame-url">
                      {doc.name.toLowerCase().replace(/\s+/g, '-')}.site
                      {doc.pages.length > 1 ? `/${currentPage.slug}` : ''}
                    </span>
                    <span className="frame-size">{deviceWidth ? `${deviceWidth}px` : 'авто'}</span>
                  </div>
                  <iframe
                    ref={iframeRef}
                    key={`${rev}-${device}`}
                    title="Превью сайта"
                    className="site-frame"
                    srcDoc={html}
                    style={{ height: frameH }}
                    sandbox="allow-scripts allow-same-origin allow-popups"
                    onLoad={flashChanges}
                  />
                </div>
                <p className="canvas-hint">
                  Правьте текст кликом на холсте · секции перетаскиваются в панели «Блоки» · Ctrl+Z отменяет
                  правку
                </p>
              </div>
            )}
          </main>
        </div>

        <aside className={`inspector ${drawer === 'insp' ? 'open' : ''}`}>
          {selectedBlock ? (
            <>
              <div className="insp-head">
                <div>
                  <span className="insp-type">{BLOCK_LABELS[selectedBlock.type].name}</span>
                  <span className="insp-id">
                    #{blocks.findIndex((b) => b.id === selectedBlock.id) + 1}
                  </span>
                </div>
                <div className="insp-actions">
                  <button className="mini" title="Выше" onClick={() => moveBlock(-1)}>
                    {icons.up}
                  </button>
                  <button className="mini" title="Ниже" onClick={() => moveBlock(1)}>
                    {icons.down}
                  </button>
                  <button className="mini" title="Дублировать" onClick={duplicateBlock}>
                    {icons.copy}
                  </button>
                  <button className="mini del" title="Удалить" onClick={deleteBlock}>
                    {icons.trash}
                  </button>
                </div>
              </div>
              <div className="panel">
                <BoxInspector
                  block={selectedBlock}
                  onPatch={patchBlock}
                  onReset={() => patchBlock('box', undefined)}
                />
                <StockPicker block={selectedBlock} onSet={patchBlock} />
                {Object.entries(selectedBlock)
                  .filter(([k]) => !['id', 'type', 'box', 'cols', 'showPages'].includes(k))
                  .map(([k, v]) => (
                    <Field key={k} path={k} name={k} value={v} onChange={patchBlock} />
                  ))}
                <button className="ghost-btn wide" onClick={deleteBlock}>
                  Удалить блок
                </button>
              </div>
            </>
          ) : (
            <div className="empty-insp">
              <div className="empty-mark">◈</div>
              <h3>Настройки блока</h3>
              <p>
                Выберите секцию на холсте или в панели «Блоки». Здесь появятся её размеры, фон, форма и все
                текстовые поля.
              </p>
              <div className="stat-row">
                <div>
                  <strong>{blocks.length}</strong>
                  <span>блоков</span>
                </div>
                <div>
                  <strong>{doc.pages.length}</strong>
                  <span>страниц</span>
                </div>
                <div>
                  <strong>{doc.theme.fontHeading}</strong>
                  <span>заголовки</span>
                </div>
              </div>
              <p className="hint">
                Всё сохраняется в браузере автоматически. Многостраничный сайт экспортируется одним HTML-файлом.
              </p>
            </div>
          )}
        </aside>
      </div>

      <div className="slides-embed" hidden={mode !== 'slides'}>
        {slidesReady && (
          <iframe ref={slidesRef} title="Презентации — Реактор" src="slides.html" />
        )}
      </div>

      {welcome && mode === 'site' && (
        <div className="welcome">
          <div className="welcome-card">
            <div className="welcome-head">
              <span className="welcome-mark">⚛</span>
              <span className="welcome-tag">бесплатно · без регистрации · без бэкенда</span>
            </div>
            <h1>Реактор</h1>
            <p className="welcome-lead">
              Конструктор сайтов прямо в браузере. Собирайте страницы из готовых секций, правьте текст кликом на
              холсте, задавайте каждому блоку свои ширину, высоту, скругление и фон — и добавляйте сколько угодно
              страниц. А если не хочется делать руками, попросите ИИ-ассистента: он бесплатно предложит план и
              меняет сайт по одному шагу — вы проверяете и применяете каждое изменение сами.
            </p>
            <div className="welcome-points">
              <div>
                <strong>{TEMPLATES.length}</strong>
                <span>готовых шаблонов</span>
              </div>
              <div>
                <strong>{Object.keys(BLOCK_LABELS).length}</strong>
                <span>типов блоков</span>
              </div>
              <div>
                <strong>{STYLE_PRESETS.length}</strong>
                <span>готовых стилей</span>
              </div>
              <div>
                <strong>∞</strong>
                <span>страниц на сайт</span>
              </div>
            </div>
            <div className="welcome-actions">
              <button className="btn primary big" onClick={startBlank}>
                Начать с пустой страницы
              </button>
              <button className="btn ghost big" onClick={openTemplates}>
                Выбрать шаблон
              </button>
              <button className="btn ghost big" onClick={openAi}>
                ✦ ИИ-ассистент
              </button>
              <button className="btn ghost big" onClick={showSlides}>
                ✦ Презентации
              </button>
            </div>
            {doc.pages.some((p) => p.blocks.length > 0) && (
              <button className="welcome-resume" onClick={() => setWelcome(false)}>
                Продолжить с «{doc.name}»
              </button>
            )}
            <p className="welcome-note">
              Черновик сохраняется в этом браузере автоматически. Экспорт — кнопка «Скачать HTML» сверху.
            </p>
            <p className="welcome-contact">
              Вопросы и идеи:{" "}
              <a href="https://t.me/w123ker" target="_blank" rel="noopener noreferrer">
                Telegram @w123ker
              </a>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
