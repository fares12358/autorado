// The Autorado lockup (brand kit, webp). tone="dark" is for always-dark grounds such as the sidebar.
// Otherwise the picture follows the page: dark lockup when the visitor's system is in dark mode.
// className sets the height, e.g. "h-8"; the picture keeps its shape.
const set = (f) => `/brand/lockup-${f}.webp 1x, /brand/lockup-${f}-2x.webp 2x`;
export function Logo({ className = 'h-8', tone = 'auto' }) {
  const img = <img src={`/brand/lockup-${tone === 'dark' ? 'on-dark' : 'on-light'}.webp`} srcSet={set(tone === 'dark' ? 'on-dark' : 'on-light')} width="600" height="124" alt="Autorado" className={`w-auto ${className}`} />;
  if (tone === 'dark') return img;
  return <picture><source media="(prefers-color-scheme: dark)" srcSet={set('on-dark')} />{img}</picture>;
}
