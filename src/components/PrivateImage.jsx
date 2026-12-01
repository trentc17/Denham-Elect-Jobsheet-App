import { useEffect, useState } from 'react';
import { fileUrl } from '../lib/storage';
import { isDataUrl } from '../lib/images';

/** Shows an image held in private storage (or a local data URL). */
export default function PrivateImage({ path, alt = '', className = '' }) {
  const [state, setState] = useState({ path: null, url: null, failed: false });
  useEffect(() => {
    let live = true;
    if (path && !isDataUrl(path)) {
      fileUrl(path)
        .then(url => live && setState({ path, url, failed: false }))
        .catch(() => live && setState({ path, url: null, failed: true }));
    }
    return () => { live = false; };
  }, [path]);
  if (!path) return null;
  const url = isDataUrl(path) ? path : state.path === path ? state.url : null;
  if (state.path === path && state.failed) return <div className={`img-placeholder ${className}`}>Image unavailable offline</div>;
  if (!url) return <div className={`img-placeholder shimmer ${className}`} aria-label="Loading image" />;
  return <img src={url} alt={alt} className={className} loading="lazy" />;
}
