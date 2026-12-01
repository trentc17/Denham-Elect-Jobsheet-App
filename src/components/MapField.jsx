import { useEffect, useRef, useState } from 'react';
import DrawingCanvas from './DrawingCanvas';
import { Button } from './ui';
import { fileUrl } from '../lib/storage';
import { compressImage, isDataUrl } from '../lib/images';
import PrivateImage from './PrivateImage';

/** Site map drawing (page 2 "Map" box). Drawn with a finger, optionally over a photo. */
export default function MapField({ value, onChange, disabled }) {
  const canvas = useRef(null);
  const fileInput = useRef(null);
  // What the canvas shows. When a drawing has just been uploaded its value
  // changes to a storage path; keep showing the current picture until the
  // stored copy's link is ready so the canvas never flashes blank.
  const [src, setSrc] = useState(isDataUrl(value) ? value : null);
  useEffect(() => {
    let live = true;
    if (!value) setSrc(null);
    else if (isDataUrl(value)) setSrc(value);
    else fileUrl(value).then(url => live && setSrc(url)).catch(() => {});
    return () => { live = false; };
  }, [value]);

  if (disabled) {
    return value
      ? <div className="map-view"><PrivateImage path={value} alt="Site map" /></div>
      : <p className="muted">No site map drawn.</p>;
  }

  const emit = () => {
    const url = canvas.current.toDataURL();
    canvas.current.markEmitted(url);
    onChange(url);
  };

  const onPhoto = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = await compressImage(file, { max: 1400 });
    onChange(url);
  };

  return (
    <div className="map-field">
      <div className="map-toolbar">
        <Button size="sm" icon="undo" onClick={() => { canvas.current.undo(); emit(); }}>Undo</Button>
        <Button size="sm" icon="image" onClick={() => fileInput.current.click()}>Draw over a photo</Button>
        <Button size="sm" icon="trash" onClick={() => { canvas.current.clear(); onChange(null); }}>Clear</Button>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={onPhoto} />
      </div>
      <DrawingCanvas ref={canvas} width={1200} height={500} value={src} onStroke={emit} className="map-canvas" ariaLabel="Site map drawing area" />
      <p className="muted small">Draw with your finger. Mark the meter box, switchboard, underground services and any other relevant locations.</p>
    </div>
  );
}
