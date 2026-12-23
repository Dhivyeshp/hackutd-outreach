/** The official HackUTD brandmark with the tool's name under it. `on` is the background it sits on. */
export function Brand({ on, animate = false }: { on: 'dark' | 'light'; animate?: boolean }) {
  return (
    <span className="block">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
      <img src={`/brand/hackutd-on-${on}.svg`} alt="HackUTD" width={126} height={36} className={animate ? 'comet' : ''} />
      <span className={`mt-1.5 block text-xs ${on === 'dark' ? 'text-white/65' : 'text-muted'}`}>SPARK outreach</span>
    </span>
  );
}
