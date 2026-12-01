// Denham Electrical brand: black, gold and silver, with the "DE" monogram
// (silver reversed D sharing its stem with a gold E).
export const BRAND = {
  black: '#111111',
  charcoal: '#1c1c1c',
  gold: '#d4a448',
  goldDark: '#8a6a1f', // gold dark enough to read on white
  silver: '#c9c9c9',
};

export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80" role="img" aria-label="Denham Electrical">
  <path d="M58 6H38A28 34 0 0 0 38 74H58Z" fill="none" stroke="${BRAND.silver}" stroke-width="8" stroke-linejoin="miter"/>
  <path d="M112 6H67V74H112M67 40H106" fill="none" stroke="${BRAND.gold}" stroke-width="8" stroke-linejoin="miter"/>
</svg>`;

export const LOGO_DATA_URI = `data:image/svg+xml,${encodeURIComponent(LOGO_SVG)}`;
