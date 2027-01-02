'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

export const EMAIL_CSS = `html,body{height:auto!important;min-height:0!important}html{overflow-y:hidden}
body{margin:0;display:flow-root;font:15px/1.625 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#1a1a1a;overflow-wrap:break-word}
img{max-width:100%}img[width]{height:auto}a{color:#b80045}`;

const hasText = (n: Node | null) => !!n?.textContent?.trim();
const isEmpty = (body: HTMLElement) => !hasText(body) && !body.querySelector('img');

/** Take out the older emails quoted at the bottom: they are already on the page. Answers written between quotes stay. */
function dropQuoted(doc: Document) {
  const outlook = doc.querySelector('#appendonsend, #divRplyFwdMsg');
  if (outlook) {
    const after = doc.createRange();
    after.setStartBefore(outlook);
    after.setEndAfter(doc.body.lastChild!);
    after.deleteContents();
  }
  const quotes = [...doc.querySelectorAll('blockquote.gmail_quote, blockquote[type=cite]')].filter((q) => !q.parentElement?.closest('blockquote'));
  if (quotes.length !== 1) return;
  const rest = doc.createRange();
  rest.setStartAfter(quotes[0]);
  rest.setEndAfter(doc.body.lastChild!);
  if (rest.toString().trim()) return;
  quotes[0].remove();
  doc.querySelectorAll('.gmail_attr').forEach((e) => e.remove());
}

/** The start of any page a stranger's email goes in: nothing loads but pictures, and nobody learns where they were opened. */
export const safeHead = () =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data: ${location.origin}; style-src 'unsafe-inline'"><meta name="referrer" content="no-referrer">`;

/** The email without scripts or the older emails quoted under it, or null when there is nothing in it to show. */
export function clean(html: string, forwarded: boolean): Document | null {
  // DOMParser never runs or loads anything.
  const parse = () => new DOMParser().parseFromString(html, 'text/html');
  let doc = parse();
  if (!forwarded) {
    dropQuoted(doc);
    if (isEmpty(doc.body)) doc = parse();
  }
  if (isEmpty(doc.body)) return null;
  doc.querySelectorAll('script, meta, base, link, title, iframe, frame, object, embed, noscript').forEach((e) => e.remove());
  doc.querySelectorAll('a, area').forEach((a) => {
    if (!/^(https?|mailto|tel):/i.test(a.getAttribute('href')?.trim() ?? '')) a.removeAttribute('href');
    a.removeAttribute('xlink:href'); // how links inside drawings are written
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  });
  doc.querySelectorAll('img').forEach((i) => i.setAttribute('src', (i.getAttribute('src') ?? '').replace(/^http:/i, 'https:')));
  while (doc.body.lastChild && !hasText(doc.body.lastChild) && (doc.body.lastChild.nodeName === 'BR' || doc.body.lastChild.nodeType === Node.TEXT_NODE)) doc.body.lastChild.remove();
  return doc;
}

/** The document for the frame, or null when there is nothing in it to show. */
function prepare(html: string, forwarded: boolean): string | null {
  const doc = clean(html, forwarded);
  return doc && `<!doctype html><html><head>${safeHead()}<style>${EMAIL_CSS}</style>${doc.head.innerHTML}</head>${doc.body.outerHTML}</html>`;
}

/**
 * One email the way its sender made it. The HTML comes from a stranger, so it lives in a frame that can't run scripts,
 * send forms or load anything but pictures. "allow-same-origin" only lets this page measure how tall it is.
 */
export function EmailBody({ html, text, forwarded, from, title = `Email from ${from}` }: { html: string | null; text: string; forwarded: boolean; from: string; title?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(60);
  const page = useMemo(() => (html ? prepare(html, forwarded) : null), [html, forwarded]);

  useEffect(() => {
    const el = frame.current;
    if (!el || !page) return;
    let seen: Document | null = null;
    const fit = () => {
      const root = el.contentDocument?.documentElement;
      if (!root || !el.contentDocument?.body) return;
      const sideways = root.scrollWidth > root.clientWidth + 1 ? 16 : 0;
      setHeight(Math.max(24, Math.ceil(root.getBoundingClientRect().height) + sideways));
    };
    const sizes = new ResizeObserver(fit);
    // Keys pressed after a click inside the email still reach SPARK's shortcuts.
    const key = (e: KeyboardEvent) => {
      const copy = new KeyboardEvent('keydown', { key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, bubbles: true, cancelable: true });
      if (!document.body.dispatchEvent(copy)) e.preventDefault();
    };
    const watch = () => {
      const doc = el.contentDocument;
      if (!doc?.body || doc === seen) return fit();
      seen = doc;
      sizes.disconnect();
      sizes.observe(doc.documentElement);
      doc.addEventListener('keydown', key);
      fit();
    };
    // Pictures can be slow, so don't wait for the whole email before showing the words.
    const early = setInterval(watch, 150);
    const loaded = () => {
      clearInterval(early);
      watch();
    };
    el.addEventListener('load', loaded);
    const stop = setTimeout(() => clearInterval(early), 15_000);
    window.addEventListener('resize', fit);
    return () => {
      clearInterval(early);
      clearTimeout(stop);
      sizes.disconnect();
      el.removeEventListener('load', loaded);
      window.removeEventListener('resize', fit);
    };
  }, [page]);

  if (!page) return <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{text}</div>;
  return <iframe ref={frame} title={title} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={page} className="block w-full bg-white" style={{ height }} />;
}

/** Pictures attached to an email. Click one to see it in full. */
export function Pictures({ items }: { items: { src: string; name: string }[] }) {
  const [failed, setFailed] = useState<string[]>([]);
  if (!items.length) return null;
  const lost = items.filter((p) => failed.includes(p.src));
  return (
    <>
      <ul className="mt-3 flex flex-wrap gap-3 empty:hidden">
        {items.filter((p) => !lost.includes(p)).map((p) => (
          <li key={p.src}>
            <a href={p.src} target="_blank" rel="noopener noreferrer" title={p.name}>
              {/* eslint-disable-next-line @next/next/no-img-element -- comes from Gmail through our own address, nothing to optimise */}
              <img src={p.src} alt={p.name} onError={() => setFailed((f) => [...f, p.src])} className="max-h-64 max-w-full rounded-[8px] ring-1 ring-black/10" />
            </a>
          </li>
        ))}
      </ul>
      {lost.length > 0 && <p className="mt-2 text-sm text-muted">Couldn&apos;t show {lost.map((p) => p.name).join(', ')}. Open it in Gmail.</p>}
    </>
  );
}
