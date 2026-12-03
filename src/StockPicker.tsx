import { useState } from 'react';
import { searchStockPhotos, type StockPhoto } from './stock';
import type { Block } from './types';

const SUGGESTIONS = ['интерьер', 'команда', 'офис', 'природа', 'еда'];

export default function StockPicker({
  block,
  onSet,
}: {
  block: Block;
  onSet: (path: string, value: unknown) => void;
}) {
  const asImage = typeof block.image === 'string';
  const asImages = Array.isArray(block.images);

  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photos, setPhotos] = useState<StockPhoto[]>([]);

  if (!asImage && !asImages) return null;

  const find = async (q: string) => {
    const term = q.trim();
    if (!term || busy) return;
    setBusy(true);
    setError('');
    try {
      setPhotos(await searchStockPhotos(term, 8));
    } catch (e) {
      setPhotos([]);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const pick = (photo: StockPhoto) => {
    if (asImage) {
      onSet('image', photo.url);
      return;
    }
    const list = Array.isArray(block.images) ? block.images : [];
    onSet('images', [...list, { url: photo.url, caption: photo.title }]);
  };

  return (
    <div className="stock">
      <div className="fld-head">
        <span>Фото из интернета</span>
      </div>
      <div className="stock-search">
        <input
          value={query}
          placeholder="Например: coffee shop interior"
          aria-label="Поиск стоковых фото"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void find(query);
          }}
        />
        <button
          className="btn primary sm"
          disabled={busy || !query.trim()}
          onClick={() => void find(query)}
        >
          {busy ? '…' : 'Найти'}
        </button>
      </div>
      <div className="stock-chips">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            className="chip"
            onClick={() => {
              setQuery(s);
              void find(s);
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {error && <div className="ai-error">{error}</div>}
      {photos.length > 0 && (
        <div className="stock-grid">
          {photos.map((photo) => (
            <button
              key={photo.id}
              className="stock-item"
              title={`${photo.title} · ${photo.source}`}
              onClick={() => pick(photo)}
            >
              <img src={photo.thumb} alt={photo.title} loading="lazy" />
              <span>{photo.title}</span>
              <em>{photo.source}</em>
            </button>
          ))}
        </div>
      )}
      {!busy && !photos.length && !error && (
        <p className="hint">
          Бесплатные фото из Openverse и Викисклада — без ключа. Клик по фото поставит его в блок
          {asImages ? ' и добавит ещё одно в галерею' : ''}. Поиск лучше работает по-английски.
        </p>
      )}
    </div>
  );
}
