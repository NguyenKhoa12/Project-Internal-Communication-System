import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, ImagePlus, Star, X } from 'lucide-react';
import { usePreferences } from '@/context/preferences';
import { PHOTO_LAYOUTS } from '@/services/notificationService';

const VISIBLE = { grid: 5, featured: 4, banner: 4 };

// Lớp CSS của khung ảnh theo cách xếp và số ảnh
function galleryClass(layout, shown) {
  if (layout === 'grid') return `pg-grid pg-grid-${Math.min(shown, 5)}`;
  return `pg-${layout} pg-${layout}-${shown}`;
}

// Ảnh trong bài
export function PhotoGallery({ photos, layout = 'grid', onOpen, onDoubleClick }) {
  const { t } = usePreferences();
  if (!photos.length) return null;

  if (photos.length === 1) {
    const [photo] = photos;
    return (
      <figure className="pg-single" onDoubleClick={onDoubleClick}>
        <button
          type="button"
          className="pg-tile-btn"
          onClick={() => onOpen?.(0)}
          aria-label={t('news.photos.open', { n: 1 })}
        >
          {photo.src ? (
            <img src={photo.src} alt={photo.caption || ''} draggable={false} />
          ) : (
            <span className="pg-loading" />
          )}
        </button>
        {photo.caption && <figcaption className="pg-caption">{photo.caption}</figcaption>}
      </figure>
    );
  }

  if (layout === 'carousel') return <PhotoCarousel photos={photos} onOpen={onOpen} onDoubleClick={onDoubleClick} />;

  const max = VISIBLE[layout] || VISIBLE.grid;
  const shown = photos.slice(0, max);
  const more = photos.length - shown.length;
  return (
    <div className={`pg ${galleryClass(layout, shown.length)}`} onDoubleClick={onDoubleClick}>
      {shown.map((photo, i) => (
        <button
          type="button"
          key={photo.key ?? photo.position ?? i}
          className="pg-tile"
          onClick={() => onOpen?.(i)}
          aria-label={photo.caption || t('news.photos.open', { n: i + 1 })}
          title={photo.caption || undefined}
        >
          {photo.src ? <img src={photo.src} alt="" draggable={false} /> : <span className="pg-loading" />}
          {more > 0 && i === shown.length - 1 && <span className="pg-more">+{more}</span>}
        </button>
      ))}
    </div>
  );
}

// Cách xếp trượt ngang
function PhotoCarousel({ photos, onOpen, onDoubleClick }) {
  const { t } = usePreferences();
  const trackRef = useRef(null);
  const [index, setIndex] = useState(0);

  const scrollTo = (next) => {
    const track = trackRef.current;
    const slide = track?.children[next];
    if (!slide) return;
    track.scrollTo({ left: slide.offsetLeft - track.offsetLeft, behavior: 'smooth' });
  };

  const onScroll = () => {
    const track = trackRef.current;
    if (!track || track.children.length < 2) return;
    if (track.scrollLeft >= track.scrollWidth - track.clientWidth - 2) {
      setIndex(photos.length - 1);
      return;
    }
    const step = track.children[1].offsetLeft - track.children[0].offsetLeft || 1;
    setIndex(Math.max(0, Math.min(photos.length - 1, Math.round(track.scrollLeft / step))));
  };

  return (
    <div className="pg-carousel" onDoubleClick={onDoubleClick}>
      <div className="pg-carousel-track" ref={trackRef} onScroll={onScroll}>
        {photos.map((photo, i) => (
          <figure key={photo.key ?? photo.position ?? i} className="pg-slide">
            <button
              type="button"
              className="pg-tile-btn"
              onClick={() => onOpen?.(i)}
              aria-label={t('news.photos.open', { n: i + 1 })}
            >
              {photo.src ? (
                <img src={photo.src} alt={photo.caption || ''} draggable={false} />
              ) : (
                <span className="pg-loading" />
              )}
            </button>
            {photo.caption && <figcaption className="pg-caption">{photo.caption}</figcaption>}
          </figure>
        ))}
      </div>
      {index > 0 && (
        <button
          type="button"
          className="pg-nav prev"
          onClick={() => scrollTo(index - 1)}
          aria-label={t('news.viewer.prev')}
        >
          <ChevronLeft size={20} />
        </button>
      )}
      {index < photos.length - 1 && (
        <button
          type="button"
          className="pg-nav next"
          onClick={() => scrollTo(index + 1)}
          aria-label={t('news.viewer.next')}
        >
          <ChevronRight size={20} />
        </button>
      )}
      <span className="pg-counter">{t('news.viewer.counter', { n: index + 1, total: photos.length })}</span>
    </div>
  );
}

// Xem ảnh lớn, kèm chú thích từng ảnh
export function PhotoViewer({ photos, index, onIndex, onClose }) {
  const { t } = usePreferences();
  const closeRef = useRef(null);
  const photo = photos[index];
  const total = photos.length;

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      else if (e.key === 'ArrowRight' && index < total - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, total, onIndex, onClose]);

  useEffect(() => {
    closeRef.current?.focus();
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  if (!photo) return null;
  return createPortal(
    <div className="pv-overlay" role="dialog" aria-modal="true" aria-label={t('news.photos.viewer')} onClick={onClose}>
      <button ref={closeRef} type="button" className="pv-close" onClick={onClose} aria-label={t('common.close')}>
        <X size={22} />
      </button>
      {total > 1 && <span className="pv-counter">{t('news.viewer.counter', { n: index + 1, total })}</span>}
      <figure className="pv-figure" onClick={(e) => e.stopPropagation()}>
        {photo.src ? <img src={photo.src} alt={photo.caption || ''} /> : <span className="pg-loading pv-loading" />}
        {photo.caption && <figcaption className="pv-caption">{photo.caption}</figcaption>}
      </figure>
      {index > 0 && (
        <button
          type="button"
          className="pv-nav prev"
          onClick={(e) => {
            e.stopPropagation();
            onIndex(index - 1);
          }}
          aria-label={t('news.viewer.prev')}
        >
          <ChevronLeft size={28} />
        </button>
      )}
      {index < total - 1 && (
        <button
          type="button"
          className="pv-nav next"
          onClick={(e) => {
            e.stopPropagation();
            onIndex(index + 1);
          }}
          aria-label={t('news.viewer.next')}
        >
          <ChevronRight size={28} />
        </button>
      )}
    </div>,
    document.body
  );
}

// Hình minh họa nhỏ của từng cách xếp
function LayoutSketch({ layout }) {
  return (
    <span className={`pl-sketch pl-${layout}`} aria-hidden="true">
      <span />
      <span />
      <span />
      {layout !== 'carousel' && <span />}
    </span>
  );
}

// Khung sửa ảnh khi soạn bài
export function PhotoEditor({ photos, coverKey, layout, max, busy, onAdd, onChange, onCover, onLayout }) {
  const { t } = usePreferences();
  const coverIndex = Math.max(
    0,
    photos.findIndex((p) => p.key === coverKey)
  );

  const move = (from, to) => {
    if (to < 0 || to >= photos.length) return;
    const next = [...photos];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  const setCaption = (key, caption) => onChange(photos.map((p) => (p.key === key ? { ...p, caption } : p)));
  const remove = (key) => onChange(photos.filter((p) => p.key !== key));

  return (
    <div className="pe">
      <div className="pe-head">
        <span className="pe-count">{t('news.photos.count', { count: photos.length, max })}</span>
      </div>

      <ul className="pe-list">
        {photos.map((photo, i) => {
          const isCover = i === coverIndex;
          return (
            <li key={photo.key} className={`pe-item ${isCover ? 'cover' : ''}`}>
              <div className="pe-thumb">
                <img src={photo.src} alt="" />
                <button
                  type="button"
                  className="pe-remove"
                  onClick={() => remove(photo.key)}
                  title={t('news.photos.remove')}
                  aria-label={`${t('news.photos.remove')} ${i + 1}`}
                >
                  <X size={14} />
                </button>
                {isCover && <span className="pe-cover-badge">{t('news.photos.isCover')}</span>}
              </div>
              <textarea
                className="pe-caption"
                rows={2}
                maxLength={500}
                value={photo.caption}
                placeholder={t('news.photos.caption')}
                aria-label={t('news.photos.captionLabel', { n: i + 1 })}
                onChange={(e) => setCaption(photo.key, e.target.value)}
              />
              <div className="pe-tools">
                <button
                  type="button"
                  className="pe-tool"
                  onClick={() => move(i, i - 1)}
                  disabled={i === 0}
                  title={t('news.photos.moveLeft')}
                  aria-label={`${t('news.photos.moveLeft')}: ${i + 1}`}
                >
                  <ArrowLeft size={15} />
                </button>
                <button
                  type="button"
                  className="pe-tool"
                  onClick={() => move(i, i + 1)}
                  disabled={i === photos.length - 1}
                  title={t('news.photos.moveRight')}
                  aria-label={`${t('news.photos.moveRight')}: ${i + 1}`}
                >
                  <ArrowRight size={15} />
                </button>
                <button
                  type="button"
                  className={`pe-tool pe-star ${isCover ? 'on' : ''}`}
                  onClick={() => onCover(photo.key)}
                  aria-pressed={isCover}
                  title={isCover ? t('news.photos.isCover') : t('news.photos.setCover')}
                >
                  <Star size={15} fill={isCover ? 'currentColor' : 'none'} />
                  <span>{t('news.photos.coverShort')}</span>
                </button>
              </div>
            </li>
          );
        })}
        {photos.length < max && (
          <li className="pe-item pe-add-item">
            <button type="button" className="pe-add" onClick={onAdd} disabled={busy}>
              <ImagePlus size={22} />
              <span>{t('news.photos.addMore')}</span>
            </button>
          </li>
        )}
      </ul>

      {photos.length > 1 && (
        <div className="pl" role="radiogroup" aria-label={t('news.photos.layout')}>
          <span className="pl-title">{t('news.photos.layout')}</span>
          <div className="pl-options">
            {PHOTO_LAYOUTS.map((id) => (
              <button
                type="button"
                key={id}
                role="radio"
                aria-checked={layout === id}
                className={`pl-option ${layout === id ? 'active' : ''}`}
                onClick={() => onLayout(id)}
              >
                <LayoutSketch layout={id} />
                <span>{t(`news.layout.${id}`)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
