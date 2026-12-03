import { useRef, useState } from 'react';
import { Button } from './ui';
import Icon from './Icon';
import PrivateImage from './PrivateImage';
import { compressImage } from '../lib/images';
import { uid } from '../lib/jobModel';
import { useToast } from './Toast';
import PhotoAnnotator from './PhotoAnnotator';

export default function PhotoField({ photos, onChange, disabled, max = 20 }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(null); // photo being drawn on
  const toast = useToast();

  const add = async e => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    try {
      const added = [];
      for (const f of files.slice(0, Math.max(0, max - photos.length))) {
        added.push({ id: uid(), path: await compressImage(f), caption: '' });
      }
      onChange([...photos, ...added]);
      if (files.length > added.length) toast.info(`Up to ${max} photos per job.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="photos">
      {photos.length > 0 && (
        <ul className="photo-grid">
          {photos.map((p, i) => (
            <li key={p.id} className="photo-card">
              <PrivateImage path={p.path} alt={p.caption || `Photo ${i + 1}`} className="photo-img" />
              {disabled ? (
                p.caption && <p className="photo-caption">{p.caption}</p>
              ) : (
                <>
                  <input
                    className="photo-caption-input"
                    value={p.caption}
                    placeholder="Add a caption"
                    aria-label={`Caption for photo ${i + 1}`}
                    onChange={e => onChange(photos.map(x => (x.id === p.id ? { ...x, caption: e.target.value } : x)))}
                  />
                  <button type="button" className="photo-draw" aria-label={`Draw on photo ${i + 1}`} onClick={() => setDrawing(p)}>
                    <Icon name="pen" size={15} /> <span>Draw</span>
                  </button>
                  <button type="button" className="photo-remove" aria-label={`Remove photo ${i + 1}`}
                    onClick={() => onChange(photos.filter(x => x.id !== p.id))}>
                    <Icon name="x" size={16} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <>
          <Button icon="camera" onClick={() => input.current.click()} loading={busy} disabled={photos.length >= max}>
            {photos.length ? 'Add more photos' : 'Add photos'}
          </Button>
          <input ref={input} type="file" accept="image/*" multiple hidden onChange={add} />
        </>
      )}
      {disabled && !photos.length && <p className="muted">No photos attached.</p>}
      {drawing && (
        <PhotoAnnotator
          photo={drawing}
          onClose={() => setDrawing(null)}
          onSave={dataUrl => {
            // A new id so the marked-up copy is stored as a fresh file.
            onChange(photos.map(x => (x.id === drawing.id ? { ...x, id: uid(), path: dataUrl } : x)));
            setDrawing(null);
            toast.success('Drawing saved on the photo.');
          }}
        />
      )}
    </div>
  );
}
