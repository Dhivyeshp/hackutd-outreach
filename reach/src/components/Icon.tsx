const PATHS = {
  home: 'M2.5 7 8 2.5 13.5 7v6.5h-4v-4h-3v4h-4z',
  contacts: 'M2.5 3h11v10h-11zM2.5 6.3h11M2.5 9.6h11M6.3 6.3V13',
  sent: 'M13.5 2.5 2.5 7l4.3 2.2L9 13.5zM13.5 2.5 6.8 9.2',
  approvals: 'M2.5 3h11v10h-11zM5.3 8.200l1.9 1.900 3.600-4',
  results: 'M3 13V8.5M8 13V3M13 13V6',
  template: 'M4 2.5h5.5L12.5 5.500V13.500H4zM9.5 2.500V5.500H12.500M6.3 8.300H10M6.3 10.800H10',
  team: 'M6 7.500a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.600M1.8 13c0-2.3 1.8-3.8 4.2-3.800s4.2 1.5 4.2 3.800M10.8 3.200a2.1 2.1 0 0 1 0 4M12 9.500c1.4.5 2.2 1.8 2.2 3.5',
};
export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
