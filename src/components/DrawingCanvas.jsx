import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

/**
 * Finger/mouse/stylus drawing surface that renders at device resolution.
 * `value` is a data URL or image URL drawn as the starting picture.
 */
const DrawingCanvas = forwardRef(function DrawingCanvas(
  { width = 1200, height = 500, value, onStroke, color = '#111111', lineWidth = 4, className = '', ariaLabel, locked = false },
  ref,
) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  const history = useRef([]);
  const dirty = useRef(false);
  const emitted = useRef(null);

  useEffect(() => {
    if (value && value === emitted.current) return; // our own output – keep undo history
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    dirty.current = false;
    history.current = [];
    if (!value) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      ctx.clearRect(0, 0, width, height);
      const s = Math.min(width / img.width, height / img.height);
      const w = img.width * s, h = img.height * s;
      ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
    };
    img.src = value;
  }, [value, width, height]);

  const pos = e => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (width / r.width), y: (e.clientY - r.top) * (height / r.height) };
  };

  const down = e => {
    if (locked) return; // locked: touches scroll the page instead of drawing
    e.preventDefault();
    const canvas = canvasRef.current;
    canvas.setPointerCapture?.(e.pointerId);
    history.current.push(canvas.getContext('2d').getImageData(0, 0, width, height));
    if (history.current.length > 30) history.current.shift();
    drawing.current = true;
    last.current = pos(e);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(last.current.x, last.current.y, lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    dirty.current = true;
  };

  const move = e => {
    if (!drawing.current) return;
    e.preventDefault();
    const ctx = canvasRef.current.getContext('2d');
    const events = e.nativeEvent.getCoalescedEvents?.() || [e.nativeEvent];
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const ev of events) {
      const p = pos(ev);
      ctx.beginPath();
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last.current = p;
    }
  };

  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onStroke?.();
  };

  useImperativeHandle(ref, () => ({
    clear() {
      const ctx = canvasRef.current.getContext('2d');
      history.current.push(ctx.getImageData(0, 0, width, height));
      ctx.clearRect(0, 0, width, height);
      dirty.current = false;
    },
    undo() {
      const prev = history.current.pop();
      if (prev) canvasRef.current.getContext('2d').putImageData(prev, 0, 0);
    },
    isEmpty() {
      const data = canvasRef.current.getContext('2d').getImageData(0, 0, width, height).data;
      for (let i = 3; i < data.length; i += 16) if (data[i] !== 0) return false;
      return true;
    },
    hasNewStrokes: () => dirty.current,
    markEmitted(v) { emitted.current = v; },
    toDataURL({ background = '#ffffff', type = 'image/png', quality } = {}) {
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const ctx = out.getContext('2d');
      if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, width, height); }
      ctx.drawImage(canvasRef.current, 0, 0);
      return out.toDataURL(type, quality);
    },
  }), [width, height]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={`draw-canvas ${locked ? 'is-locked' : ''} ${className}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={up}
      role="img"
      aria-label={ariaLabel}
    />
  );
});

export default DrawingCanvas;
