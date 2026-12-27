const PATHS = {
  inbox: 'M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z',
  todo: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5.5l3.5 2',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
  sent: 'M21 3 3 10.5l7 3 3 7.5zM21 3 10 13.5',
  later: 'M20.5 9.5 21 3 3 10.5l5.5 2.4M21 3 8.5 12.9V17M16.5 21.5a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM16.5 14v2.7l1.8 1',
  draft: 'M6 3h8l5 5v13H6zM14 3v5h5',
  all: 'M3 6h18v13H3zM3 7l9 6.5L21 7',
  people: 'M4 4h16v16H4zM4 9.5h16M4 14.5h16M10 9.5V20',
  activity: 'M4 12h4l2.5-7 4 14 2.5-7H21',
  approve: 'M4 12.5 9.5 18 20 6.5',
  results: 'M5 20v-7M12 20V4M19 20v-11',
  template: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 6M18 14.8c2.2.8 3.5 2.6 3.5 5.2',
  tag: 'M4 4h7l9 9-7 7-9-9zM8.2 8.2h.01',
  write: 'M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21',
  menu: 'M3 6h18M3 12h18M3 18h18',
  refresh: 'M20 12a8 8 0 1 1-2.5-5.8M20 3.5V8h-4.5',
  left: 'M14.5 6 8.5 12l6 6',
  right: 'M9.5 6l6 6-6 6',
  clip: 'M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8',
  archive: 'M4 4h16v4H4zM5.5 8v12h13V8M12 11v5.5M9.5 14l2.5 2.5 2.5-2.5',
  trash: 'M4 6.5h16M9 6.5V4h6v2.5M6 6.5 7 20h10l1-13.5M10 10.5v6M14 10.5v6',
  spam: 'M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2zM12 7.5v5.5M12 16.3h.01',
  unread: 'M20.5 10v9h-17V6H14M3.5 7l8.5 6 3.5-2.5M19 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  read: 'M3.5 10 12 4l8.5 6v10h-17zM3.5 10l8.5 6 8.5-6',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M20 12H5M11 6l-6 6 6 6',
};
export type Icon = keyof typeof PATHS;
export const Glyph = ({ name, solid }: { name: Icon; solid?: boolean }) => (
  <svg aria-hidden viewBox="0 0 24 24" width={18} height={18} fill={solid ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" className="block shrink-0"><path d={PATHS[name]} /></svg>
);
