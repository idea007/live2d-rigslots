const paths = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20.7 14.2a8.7 8.7 0 0 1-10.9-10.9 8.8 8.8 0 1 0 10.9 10.9Z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.7 9.2a2.5 2.5 0 0 1 4.9.6c0 1.8-2.6 2-2.6 4M12 17h.01"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4" transform="rotate(-9 12 12)"/><g fill="currentColor" stroke="none"><circle cx="8" cy="8.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="16" cy="15.5" r="1.4"/></g>',
  frame: '<path d="M8 3H4v4m12-4h4v4M4 17v4h4m12-4v4h-4"/><rect x="7" y="7" width="10" height="10" rx="2"/>',
  grid: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M9 4v16m6-16v16M4 9h16M4 15h16"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6m16-10-7 7M4 20l7-7"/>',
  compress: '<path d="M20 10h-6V4M4 14h6v6m4-10 6-6m-10 10-6 6"/>',
  sliders:
    '<path d="M3 6h9m4 0h5M3 12h3m5 0h10M3 18h11m5 0h2"/><circle cx="14" cy="6" r="2"/><circle cx="8.5" cy="12" r="2"/><circle cx="16.5" cy="18" r="2"/>',
  reset: '<path d="M4 10a8.2 8.2 0 1 1 1.4 7M4 4v6h6"/>',
  breath: '<path d="M3 8h11a2.5 2.5 0 1 0-2.3-3.4M3 12h16a2 2 0 1 0-1.9-2.6M3 16h10a2.5 2.5 0 1 1-2.3 3.4"/>',
  motion: '<path d="M3 6h3c4 0 6 12 10 12h5m-3-3 3 3-3 3M3 18h3c4 0 6-12 10-12h5m-3-3 3 3-3 3"/>',
  user: '<circle cx="12" cy="8.5" r="3.3"/><path d="M5 20v-1.7a7 7 0 0 1 14 0V20"/>',
  portrait:
    '<path d="M5 9V5h4m6 0h4v4M5 15v4h4m6 0h4v-4"/><circle cx="12" cy="10" r="2"/><path d="M8.6 16c.4-2 2-3 3.4-3s3 .9 3.4 3"/>',
  full: '<circle cx="12" cy="4.5" r="1.7"/><path d="M8 11l2-3h4l2 3m-4-2v5m-3 6 3-6 3 6"/>',
  pointer: '<path d="m5 3 4 17 3.2-7 6.8-3z"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  left: '<path d="m14 5-7 7 7 7"/>',
  right: '<path d="m10 5 7 7-7 7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  none: '<circle cx="12" cy="12" r="8"/><path d="m6.5 17.5 11-11"/>',
};
export function svg(name) {
  return (
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (paths[name] || '') +
    '</svg>'
  );
}
export function applyIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = svg(el.dataset.icon);
  });
}
