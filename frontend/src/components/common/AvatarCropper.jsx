import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { usePreferences } from '@/context/preferences';
import { cropToSquare } from '@/utils/image';
import './AvatarCropper.css';

const MAX_ZOOM = 4;
const ZOOM_STEP = 0.1;
const MOVE_STEP = 10;

// Khung chỉnh ảnh đại diện trước khi lưu
export default function AvatarCropDialog({ src, onCancel, onConfirm, onError }) {
  const { t } = usePreferences();
  const [stage] = useState(() => Math.min(280, Math.max(200, window.innerWidth - 96)));
  const [natural, setNatural] = useState(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const imgRef = useRef(null);
  const stageRef = useRef(null);
  const dragRef = useRef(null);

  const cover = natural ? stage / Math.min(natural.w, natural.h) : 1;

  // Giữ ảnh phủ kín khung
  const clampView = useCallback(
    (v) => {
      if (!natural) return v;
      const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom));
      const scale = cover * zoom;
      const maxX = (natural.w * scale - stage) / 2;
      const maxY = (natural.h * scale - stage) / 2;
      return {
        zoom,
        x: Math.max(-maxX, Math.min(maxX, v.x)),
        y: Math.max(-maxY, Math.min(maxY, v.y)),
      };
    },
    [natural, cover, stage]
  );

  // Thu phóng quanh một điểm
  const zoomTo = useCallback(
    (nextZoom, px = 0, py = 0) => {
      setView((v) => {
        const zoom = Math.min(MAX_ZOOM, Math.max(1, nextZoom(v.zoom)));
        const k = zoom / v.zoom;
        return clampView({ zoom, x: px + (v.x - px) * k, y: py + (v.y - py) * k });
      });
    },
    [clampView]
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0015);
      zoomTo((z) => z * factor, e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomTo]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const onLoad = () => {
    const img = imgRef.current;
    setNatural({ w: img.naturalWidth, h: img.naturalHeight });
    stageRef.current?.focus();
  };

  const onPointerDown = (e) => {
    if (!natural || e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: view.x, y: view.y };
    setDragging(true);
  };

  const onPointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
    setView((v) => clampView({ ...v, x: drag.x + e.clientX - drag.startX, y: drag.y + e.clientY - drag.startY }));
  };

  const endDrag = (e) => {
    if (dragRef.current?.id !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  };

  // Điều khiển ảnh bằng bàn phím
  const onStageKeyDown = (e) => {
    const step = e.shiftKey ? MOVE_STEP * 4 : MOVE_STEP;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      setView((v) => clampView({ ...v, x: v.x + dx, y: v.y + dy }));
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomTo((z) => z + ZOOM_STEP);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomTo((z) => z - ZOOM_STEP);
    }
  };

  const reset = () => setView({ zoom: 1, x: 0, y: 0 });

  // Cắt đúng phần đang nằm trong khung
  const confirm = () => {
    if (!natural) return;
    const scale = cover * view.zoom;
    const left = stage / 2 + view.x - (natural.w * scale) / 2;
    const top = stage / 2 + view.y - (natural.h * scale) / 2;
    try {
      onConfirm(cropToSquare(imgRef.current, -left / scale, -top / scale, stage / scale));
    } catch (err) {
      onError(err);
    }
  };

  // Vị trí và cỡ ảnh trong khung
  const imageStyle = (size) => {
    if (!natural) return { visibility: 'hidden' };
    const k = size / stage;
    const scale = cover * view.zoom * k;
    const w = natural.w * scale;
    const h = natural.h * scale;
    return {
      width: w,
      height: h,
      transform: `translate(${view.x * k - w / 2}px, ${view.y * k - h / 2}px)`,
    };
  };

  return (
    <div className="modal-overlay crop-overlay" role="presentation">
      <div className="modal-box crop-box" role="dialog" aria-modal="true" aria-labelledby="crop-title">
        <div className="crop-head">
          <h3 id="crop-title">{t('upload.cropTitle')}</h3>
          <button
            type="button"
            className="crop-close"
            onClick={onCancel}
            title={t('common.close')}
            aria-label={t('common.close')}
          >
            <X size={18} />
          </button>
        </div>
        <p className="crop-hint">{t('upload.cropHint')}</p>

        <div className="crop-body">
          <div
            ref={stageRef}
            className={`crop-stage ${dragging ? 'dragging' : ''} ${natural ? '' : 'loading'}`}
            style={{ width: stage, height: stage }}
            tabIndex={0}
            role="application"
            aria-label={t('upload.cropStage')}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={onStageKeyDown}
          >
            <img
              ref={imgRef}
              className="crop-image"
              src={src}
              alt=""
              draggable={false}
              style={imageStyle(stage)}
              onLoad={onLoad}
              onError={() => onError(new Error('invalid-image'))}
            />
            <span className="crop-mask" aria-hidden="true">
              <span className="crop-grid" />
            </span>
            {!natural && <span className="crop-spinner" aria-hidden="true" />}
          </div>

          <div className="crop-side">
            <span className="crop-side-title">{t('upload.cropPreview')}</span>
            <div className="crop-previews">
              {[88, 44].map((size) => (
                <span key={size} className="crop-preview" style={{ width: size, height: size }}>
                  {natural && <img src={src} alt="" draggable={false} style={imageStyle(size)} />}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="crop-zoom">
          <button
            type="button"
            className="crop-zoom-btn"
            onClick={() => zoomTo((z) => z - ZOOM_STEP * 2)}
            disabled={!natural || view.zoom <= 1}
            title={t('upload.zoomOut')}
            aria-label={t('upload.zoomOut')}
          >
            <ZoomOut size={18} />
          </button>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={view.zoom}
            disabled={!natural}
            onChange={(e) => zoomTo(() => Number(e.target.value))}
            aria-label={t('upload.zoom')}
          />
          <button
            type="button"
            className="crop-zoom-btn"
            onClick={() => zoomTo((z) => z + ZOOM_STEP * 2)}
            disabled={!natural || view.zoom >= MAX_ZOOM}
            title={t('upload.zoomIn')}
            aria-label={t('upload.zoomIn')}
          >
            <ZoomIn size={18} />
          </button>
        </div>

        <div className="modal-actions crop-actions">
          <button type="button" className="crop-reset" onClick={reset} disabled={!natural}>
            <RotateCcw size={15} /> {t('upload.cropReset')}
          </button>
          <button type="button" className="secondary-btn" onClick={onCancel}>
            {t('common.cancel')}
          </button>
          <button type="button" className="primary-btn" onClick={confirm} disabled={!natural}>
            {t('upload.cropSave')}
          </button>
        </div>
      </div>
    </div>
  );
}
