import { useRef, useState } from 'react';
import DrawingCanvas from './DrawingCanvas';
import PrivateImage from './PrivateImage';
import { Button, Modal } from './ui';
import Icon from './Icon';

export default function SignatureField({ label, value, onChange, disabled, error }) {
  const [open, setOpen] = useState(false);
  const pad = useRef(null);

  const save = () => {
    if (pad.current.isEmpty()) { onChange(null); setOpen(false); return; }
    onChange(pad.current.toDataURL({ background: null }));
    setOpen(false);
  };

  return (
    <div className={`signature-field ${error ? 'field-error' : ''}`}>
      <span className="sig-label">{label}</span>
      <button
        type="button"
        className={`sig-box ${value ? 'has-sig' : ''}`}
        onClick={() => !disabled && setOpen(true)}
        disabled={disabled}
        aria-label={value ? `${label} – tap to re-sign` : `${label} – tap to sign`}
      >
        {value ? <PrivateImage path={value} alt={`${label} signature`} className="sig-img" /> : (
          <span className="sig-empty"><Icon name="pen" /> Tap to sign</span>
        )}
      </button>
      {value && !disabled && (
        <button type="button" className="link-btn" onClick={() => onChange(null)}>Clear signature</button>
      )}
      <Modal
        open={open}
        title={label}
        onClose={() => setOpen(false)}
        size="lg"
        footer={<>
          <Button icon="undo" onClick={() => pad.current?.undo()}>Undo</Button>
          <Button icon="trash" onClick={() => pad.current?.clear()}>Clear</Button>
          <Button variant="primary" icon="check" onClick={save}>Use signature</Button>
        </>}
      >
        <p className="muted small">Sign inside the box with your finger or a stylus. Turn your phone sideways for more room.</p>
        <div className="sig-pad-wrap">
          <DrawingCanvas ref={pad} width={1000} height={360} lineWidth={5} className="sig-pad" ariaLabel="Signature pad" />
          <span className="sig-line" aria-hidden />
        </div>
      </Modal>
    </div>
  );
}
