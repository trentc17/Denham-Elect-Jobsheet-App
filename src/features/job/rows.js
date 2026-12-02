// Work out total hours from start/finish (+ travel), e.g. 07:00–11:30 + 0.5 = 5.
// Travel can be typed freely; anything marked "inc" (e.g. "0.5 (inc)") is
// already included in the start/finish times, so it isn't added again.
export const travelIncluded = travel => /\binc/i.test(String(travel || ''));

export function computeHours(start, finish, travel) {
  const t = v => {
    const m = /^(\d{1,2}):(\d{2})/.exec(v || '');
    return m ? Number(m[1]) + Number(m[2]) / 60 : null;
  };
  const s = t(start), f = t(finish);
  if (s === null || f === null) return '';
  let h = f - s;
  if (h < 0) h += 24; // past midnight
  const tr = parseFloat(String(travel || '').replace(/[^0-9.]+/g, ' ').trim());
  if (Number.isFinite(tr) && !travelIncluded(travel)) h += tr;
  return String(Math.round(h * 100) / 100);
}
