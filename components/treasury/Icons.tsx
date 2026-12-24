const PATHS = {
  play: <path d="M8 5.5v13l11-6.5Z" fill="currentColor" stroke="none" />,
  edit: <path d="M5 19l1-4.5L16.5 4 20 7.5 9.5 18Zm9-12.5L17.5 10" />,
  remove: <path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7M10.3 10.5v5.5M13.7 10.5v5.5" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="m5 12.5 4.8 4.8L19 7.5" />,
  "audio-only": <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3" />,
  "video-only": <><rect x="3.5" y="6" width="17" height="12" /><path d="m10.3 9.5 4 2.5-4 2.5Z" fill="currentColor" /></>,
  "audio-video": <><rect x="3" y="6" width="11" height="12" /><path d="M17.3 9.5v5M20.5 7.5v9" /></>,
};
export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return <svg viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{PATHS[name]}</svg>;
}
