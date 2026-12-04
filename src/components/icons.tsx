/**
 * Line icons on a 24-unit grid with one stroke weight, drawn to match StripDaddy's set so the
 * OuiDaddy apps read as a family. Paths only: they take the text colour and stay sharp.
 */
export const ICON = {
  home: "M4 11l8-7l8 7v9H4z",
  lut: "M4 4h16v16H4z M4 9.33h16 M4 14.67h16 M9.33 4v16 M14.67 4v16",
  camera: "M4 8h3l1.5-2.5h7L17 8h3v11H4z M12 16.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z",
  library: "M6 4h12v16l-6-3.5L6 20z",
  cloud: "M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 9.2 4.5 4.5 0 0 0 7 18z",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z",
  heart: "M12 20s-7-4.35-7-10a4 4 0 0 1 7-2.65A4 4 0 0 1 19 10c0 5.65-7 10-7 10z",
  coffee: "M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z M16 10h1.5a2.5 2.5 0 0 1 0 5H16 M8 3.5c0 1 1 1 1 2s-1 1-1 2 M11.5 3.5c0 1 1 1 1 2s-1 1-1 2",
  share: "M12 3v12 M8 7l4-4 4 4 M5 13v6h14v-6",
  redact: "M4 5h16v14H4z M7 10h10v4H7z",
  resize: "M4 14v6h6 M4 20l6-6 M20 10V4h-6 M20 4l-6 6",
  compress: "M4 9h5V4 M4 4l5 5 M20 15h-5v5 M20 20l-5-5",
  strip: "M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1",
  settings: "M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 5v4 M9 15v4",
  info: "M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18z M12 11v5 M12 7.6h.01",
  upload: "M12 15V4 M7.5 8.5L12 4l4.5 4.5 M4 15v5h16v-5",
  download: "M12 4v11 M7.5 10.5L12 15l4.5-4.5 M4 20h16",
  shield: "M12 3l7 3v5c0 4.5-3 8-7 10c-4-2-7-5.5-7-10V6z M9 12l2 2l4-4",
  wifi: "M2 9a15 15 0 0 1 20 0 M5 12.5a10 10 0 0 1 14 0 M8.5 16a5 5 0 0 1 7 0 M12 19.5h.01",
  chevronRight: "M9 6l6 6l-6 6",
  external: "M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6",
  apply: "M7 7h13v13H7z M4 17V4h13 M7 16.5l3.5-3.5l3 3l2-2l4.5 4.5",
  globe: "M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18z M3 12h18 M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9s1.3-6.4 3.8-9z",
  edit: "M4 6h16v13H4z M7.5 15.5l3.2-3.5l2.6 2.6l1.8-1.8l2.4 2.7 M15.5 9.6h.01",
  presets: "M12 3l9 4.5l-9 4.5l-9-4.5z M3 12l9 4.5l9-4.5 M3 16.5l9 4.5l9-4.5",
  film: "M5 3h14v18H5z M8 3v18 M16 3v18 M5 7h3 M5 11h3 M5 15h3 M16 7h3 M16 11h3 M16 15h3",
  undo: "M9 14L4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "M15 14l5-5l-5-5 M20 9H10a6 6 0 0 0 0 12h3",
  crop: "M6 2v16h16 M2 6h16v16",
  compare: "M12 3v18 M4 5h16v14H4z",
  rotate: "M4 12a8 8 0 1 0 2.3-5.6 M4 4v4h4",
  flip: "M12 3v18 M8 7L3 17h5z M16 7l5 10h-5z",
  zoom: "M11 18a7 7 0 1 0 0-14a7 7 0 0 0 0 14z M20 20l-4-4 M11 8v6 M8 11h6",
  star: "M12 3l2.7 5.6l6.1.9l-4.4 4.3l1 6.1L12 17l-5.4 2.9l1-6.1l-4.4-4.3l6.1-.9z",
  plus: "M12 5v14 M5 12h14",
  close: "M6 6l12 12 M18 6L6 18",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  text: "M4 6h16 M4 12h10 M4 18h13",
  scan: "M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M8 9h8 M8 12h8 M8 15h5",
  file: "M6 3h8l4 4v14H6z M14 3v4h4",
  trash: "M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13",
  install: "M12 3v12 M7.5 10.5L12 15l4.5-4.5 M5 21h14",
  eye: "M2.5 12s3.5-6.5 9.5-6.5s9.5 6.5 9.5 6.5s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z M12 14.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5z",
  eyeOff: "M4 4l16 16 M9.9 5.7A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4 M6.4 6.9A16.6 16.6 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4.3-1.1",
  linear: "M4 4h16v16H4z M4 9h16 M4 15h16 M12 7v10",
  radial: "M12 20a8 8 0 1 0 0-16a8 8 0 0 0 0 16z M12 14.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5z",
  mask: "M4 4h16v16H4z M12 4a8 8 0 0 0 0 16z",
  copy: "M8 8h12v12H8z M16 8V4H4v12h4",
  paste: "M8 5H5v16h14V5h-3 M8 3h8v4H8z",
  check: "M5 12.5l4.5 4.5L19 7",
  brush: "M19.5 4.5c-2 1.2-6.6 5.2-8.6 7.6l2 2c2.4-2 6.4-6.6 7.6-8.6z M10.4 13c-1.9 0-3.4 1.5-3.4 3.4c0 1.2-.8 2.3-2.5 2.6c1.2 1 2.6 1.5 4 1.5c2.4 0 4-1.7 4-4z",
  drop: "M12 3.5c3.5 4.2 6 7.4 6 10.5a6 6 0 0 1-12 0c0-3.1 2.5-6.3 6-10.5z",
  motion: "M3 8h8 M3 12h11 M3 16h8 M14 7l5 5l-5 5",
  burst: "M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M12 3v4 M12 17v4 M3 12h4 M17 12h4 M5.6 5.6l2.8 2.8 M15.6 15.6l2.8 2.8 M18.4 5.6l-2.8 2.8 M8.4 15.6l-2.8 2.8",
  heal: "M4.9 13.4l8.5-8.5a3 3 0 0 1 4.2 0l1.5 1.5a3 3 0 0 1 0 4.2l-8.5 8.5a3 3 0 0 1-4.2 0l-1.5-1.5a3 3 0 0 1 0-4.2z M9.5 9.5l5 5",
  clone: "M9 4.5h6v4.5l2.5 3h-11L9 9z M5 12h14v3.5H5z M6 19.5h12",
  spot: "M12 15.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z M12 3v3 M12 18v3 M3 12h3 M18 12h3",
  eraser: "M8.5 19.5h11 M4.6 14.6l8.5-8.5a2 2 0 0 1 2.8 0l2.5 2.5a2 2 0 0 1 0 2.8l-7.7 7.7H8.5l-3.9-3.9a.4.4 0 0 1 0-.6z M9 10.2l5.3 5.3",
} as const;

export type IconName = keyof typeof ICON;

export function Icon({ name, size = 20, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      className={`icon ${className}`}
      aria-hidden
    >
      <path d={ICON[name]} />
    </svg>
  );
}
