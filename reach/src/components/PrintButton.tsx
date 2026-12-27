'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { say } from '@/lib/outbox';
import { clean, EMAIL_CSS, safeHead } from './EmailBody';
import type { ThreadEmail } from './EmailThread';
import { linkCls } from './ui';

/** Sent by the desktop app's File > Print (desktop/main.js). Taking it over keeps the app from printing the whole window. */
const PRINT_EVENT = 'spark:print';
/** A picture that never arrives shouldn't hold up the page. */
const PICTURE_WAIT = 6_000;

const PAGE_CSS = `@page{margin:0.6in}body{margin:0;font:14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#1a1a1a;overflow-wrap:break-word}
h1{margin:0 0 12px;font-size:20px;font-weight:600;line-height:1.3}article{border-top:1px solid #ccc;padding:14px 0 18px}header{margin-bottom:12px;break-after:avoid;break-inside:avoid;font-size:12px;color:#555}
header p{margin:0}header .from{display:flex;justify-content:space-between;gap:16px;font-size:14px;color:#1a1a1a}.from span{flex-shrink:0;font-size:12px;color:#555}
.text{white-space:pre-wrap}.picture{display:block;max-width:100%;max-height:8in;margin-top:12px;break-inside:avoid}.files{margin:12px 0 0;font-size:12px;color:#555}`;
/** Paper has no scrolling, and an email may not place itself on top of the others. */
const PAPER_CSS = 'html,body{overflow:visible!important}*{position:static!important}';

const when = (at: string) => new Date(at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Print the subject and every email in full. They go in a page of their own, because a browser can't split the frames
 * the emails are shown in between two sheets. Like those frames it runs no scripts; each email's styles stay inside it.
 */
async function printEmails(title: string, emails: ThreadEmail[]): Promise<void> {
  // The last one stays until now: the print dialog can still be reading it after print() returns.
  document.querySelectorAll('iframe[data-print]').forEach((f) => f.remove());
  const frame = document.createElement('iframe');
  frame.dataset.print = '';
  frame.title = 'Printed emails';
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.srcdoc = `<!doctype html><html lang="en"><head>${safeHead()}<style>${PAGE_CSS}</style></head><body></body></html>`;
  const ready = new Promise((done) => frame.addEventListener('load', done, { once: true }));
  document.body.append(frame);
  await ready;
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) return; // they moved on
  doc.title = title;

  const pictures: HTMLImageElement[] = [];
  const add = (to: Element, tag: string, text = '', className = '') => {
    const el = doc.createElement(tag);
    el.textContent = text;
    if (className) el.className = className;
    return to.appendChild(el);
  };
  add(doc.body, 'h1', title);
  for (const e of emails) {
    const article = add(doc.body, 'article');
    const header = add(article, 'header');
    const from = add(header, 'p', '', 'from');
    add(from, 'b', e.from);
    add(from, 'span', when(e.at));
    if (e.to) add(header, 'p', `to ${e.to}`);
    if (e.cc) add(header, 'p', `cc ${e.cc}`);
    const email = e.html ? clean(e.html, e.forwarded) : null;
    if (email) {
      const style = email.createElement('style');
      style.textContent = EMAIL_CSS;
      email.head.prepend(style);
      const paper = email.createElement('style');
      paper.textContent = PAPER_CSS;
      email.head.append(paper);
      email.querySelectorAll('img').forEach((i) => i.removeAttribute('loading'));
      const shadow = add(article, 'div').attachShadow({ mode: 'open' });
      shadow.append(doc.importNode(email.documentElement, true));
      pictures.push(...shadow.querySelectorAll('img'));
    } else add(article, 'div', e.text, 'text');
    for (const p of e.pictures) {
      const img = add(article, 'img', '', 'picture') as HTMLImageElement;
      img.alt = p.name;
      img.src = p.src;
      pictures.push(img);
    }
    if (e.attachments.length) add(article, 'p', `Attached: ${e.attachments.join(', ')}`, 'files');
  }
  const loaded = pictures.map((i) => i.complete || new Promise((done) => ['load', 'error'].forEach((k) => i.addEventListener(k, done, { once: true }))));
  await Promise.race([Promise.all(loaded), new Promise((done) => setTimeout(done, PICTURE_WAIT))]);
  frame.contentWindow?.print(); // gone when another conversation was printed meanwhile
}

/** Prints the open conversation. Cmd or Ctrl+P does the same, rather than printing the window with its menus. */
export function PrintButton({ title, emails }: { title: string; emails: ThreadEmail[] }) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const print = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await printEmails(title, emails);
    } catch (e) {
      say((e as Error).message, { tone: 'red' });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [title, emails]);
  useEffect(() => {
    if (!emails.length) return;
    const mac = /Mac/.test(navigator.userAgent);
    const onKey = (e: KeyboardEvent) => {
      // On a Mac, Ctrl+P in a text box moves up a line.
      if (e.key.toLowerCase() !== 'p' || e.shiftKey || e.altKey || !(mac ? e.metaKey && !e.ctrlKey : e.ctrlKey)) return;
      e.preventDefault();
      if (!e.repeat) void print();
    };
    const onMenu = (e: Event) => {
      e.preventDefault();
      void print();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(PRINT_EVENT, onMenu);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(PRINT_EVENT, onMenu);
    };
  }, [emails, print]);
  if (!emails.length) return null;
  return <button type="button" className={`${linkCls} disabled:opacity-45`} title="Print this conversation (Cmd or Ctrl+P)" disabled={busy} onClick={() => void print()}>Print</button>;
}
