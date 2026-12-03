import { useEffect, useRef, useState } from 'react';
import DrawingCanvas from './DrawingCanvas';
import { Button, Modal, Spinner } from './ui';
import { fileUrl } from '../lib/storage';
import { isDataUrl } from '../lib/images';

const COLOURS = [
  { name: 'Red', value: '#e11d2e' },
  { name: 'Yellow', value: '#facc15' },
  { name: 'Black', value: '#111111' },
];

/** Draw on a photo with a finger (circle a fault, add an arrow) and save it as a new picture. */
export default function PhotoAnnotator({ photo, onSave, onClose }) {
  const canvas = useRef(null);
  const [img, setImg] = useState(null); // { url, w, h }
  const [colour, setColour] = useState(COLOURS[0].value);
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const url = isDataUrl(photo.path) ? photo.path : await fileUrl(photo.path);
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => {
          const s = Math.min(1, 1600 / Math.max(el.naturalWidth, el.naturalHeight));
          if (live) setImg({ url, w: Math.round(el.naturalWidth * s), h: Math.round(el.naturalHeight * s) });
        };
        el.onerror = () => live && setError('The photo could not be loaded.');
        el.src = url;
      } catch { if (live) setError('The photo could not be loaded.'); }
    })();
    return () => { live = false; };
  }, [photo.path]);

  const save = () => onSave(canvas.current.toDataURL({ background: '#ffffff', type: 'image/jpeg', quality: 0.85 }));

  return (
    <Modal open title="Draw on photo" onClose={onClose} size="lg"
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" icon="check" disabled={!img} onClick={save}>Save drawing</Button>
      </>}>
      <div className="annotate-tools">
        <div className="seg" role="group" aria-label="Pen colour">
          {COLOURS.map(c => (
            <button key={c.value} type="button" className={`seg-btn swatch ${colour === c.value ? 'on on-time' : ''}`}
              aria-pressed={colour === c.value} aria-label={c.name} onClick={() => setColour(c.value)}>
              <span className="swatch-dot" style={{ background: c.value }} />
            </button>
          ))}
        </div>
        <Button size="sm" icon="undo" disabled={!img} onClick={() => canvas.current.undo()}>Undo</Button>
        <Button size="sm" icon="refresh" disabled={!img} onClick={() => setResetKey(k => k + 1)}>Start again</Button>
      </div>
      {error ? <p className="field-msg error">{error}</p> : !img ? <Spinner label="Opening photo…" /> : (
        <div className="annotate-wrap">
          <DrawingCanvas key={resetKey} ref={canvas} width={img.w} height={img.h} value={img.url}
            color={colour} lineWidth={Math.max(5, Math.round(img.w / 180))} className="annotate-canvas" ariaLabel="Draw on the photo" />
        </div>
      )}
      <p className="muted small">Draw with your finger – circle the problem or add an arrow. Saving replaces the photo with your marked-up copy.</p>
    </Modal>
  );
}
