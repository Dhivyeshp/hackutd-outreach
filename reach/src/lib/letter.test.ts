import { describe, expect, it } from 'vitest';
import { editorHtml, isPlainLetter, letterHtml, letterText, markedText, type Line } from './letter';
import { textToHtml } from './template';

const body = (t: string) => letterHtml(t).replace(/ style="[^"]*"/g, '');

describe('letterHtml', () => {
  it('leaves ordinary text as it always was', () => {
    for (const t of ['Hi\nthere\n\nSee https://a.example/x_y_z?a=1&b=2.', '5 * 3 * 2 = 30', 'snake_case_name and a*b*c', '--\nKim', '*', '**', 'a <b>']) expect(letterHtml(t)).toBe(textToHtml(t));
  });
  it('shows the marks', () => {
    expect(body('*Gold tier*, _please_.')).toBe('<p><b>Gold tier</b>, <i>please</i>.</p>');
    expect(body('See [the *deck*](https://a.example/a_b_c?x=1&y=2)!')).toBe('<p>See <a href="https://a.example/a_b_c?x=1&amp;y=2">the *deck*</a>!</p>');
    expect(body('We offer:\n- a booth\n- *two* talks\nThanks')).toBe('<p>We offer:</p><ul><li>a booth</li><li><b>two</b> talks</li></ul><p>Thanks</p>');
  });
  it('takes an address without the https part', () => {
    expect(body('[us](hackutd.co/x_y)')).toBe('<p><a href="https://hackutd.co/x_y">us</a></p>');
    expect(letterHtml('see [1](below)')).toBe(textToHtml('see [1](below)'));
  });
  it('can never make a tag or another kind of link', () => {
    expect(letterHtml('[x](javascript:alert(1)) *<img src=x onerror=a>* [a](https://b"onclick="x)')).not.toMatch(/<img|href="java|" ?onclick="/);
  });
  it('knows when there is formatting', () => {
    expect(['Hi https://a.example', 'Hi *you*', '- a', '[a](https://a.example)'].map((t) => isPlainLetter(letterHtml(t)))).toEqual([true, false, false, false]);
    expect(letterText('See [the deck](https://a.example)')).toBe('See the deck <https://a.example>');
  });
});

describe('markedText', () => {
  const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
  /** Every letter with how it looks. */
  const seen = (html: string) => {
    const now = { b: 0, i: 0, a: '', li: 0 };
    const out: string[] = [];
    for (const [t, tag] of html.matchAll(/<\/?(\w+)[^>]*>|&[#\w]+;|[^<&]/g)) {
      if (tag === 'b' || tag === 'i' || tag === 'li') now[tag] += t[1] === '/' ? -1 : 1;
      if (tag === 'a') now.a = /href="([^"]*)"/.exec(t)?.[1] ?? '';
      const c = tag ? '' : t.length > 1 ? NAMED[t.slice(1, -1)] : t;
      if (c.trim()) out.push(`${c}${now.b ? 'b' : ''}${now.i ? 'i' : ''}${now.li ? '-' : ''}${now.a}`);
    }
    return out;
  };
  const wanted = (lines: Line[]) => lines.flatMap((l) => l.runs.flatMap((r) => [...r.text].filter((c) => c.trim()).map((c) => `${c}${r.bold ? 'b' : ''}${r.italic ? 'i' : ''}${l.bullet ? '-' : ''}${r.href ?? ''}`)));

  it('stays readable where it can', () => {
    expect(markedText([{ runs: [{ text: 'We offer ' }, { text: 'gold ', bold: true }, { text: 'and more' }] }, { runs: [] }, { bullet: true, runs: [{ text: 'a booth', italic: true }, { text: '.' }] }])).toBe('We offer *gold* and more\n\n- _a booth_.');
    expect(markedText([{ runs: [{ text: 'See ' }, { text: 'the deck', href: 'https://a.example/x_(1)' }] }])).toBe('See [the deck](https://a.example/x_%281%29)');
  });
  it('formats part of a word and leaves typed signs alone', () => {
    const part: Line[] = [{ runs: [{ text: 'Gen' }, { text: 'AI', bold: true }, { text: 's' }] }];
    expect(body(markedText(part))).toBe('<p>Gen<b>AI</b>s</p>');
    expect(letterText(markedText(part))).toBe('Gen*AI*s');
    for (const t of ['*not bold*', '_x_ and [a](https://b.example)', '- not a list', '* nor this']) {
      expect(body(markedText([{ runs: [{ text: t }] }])).replace(/<\/?p>|<a [^>]*>|<\/a>/g, '')).toBe(t);
    }
  });
  it('always arrives the way it looked', () => {
    let seed = 7;
    const n = (to: number) => (seed = (seed * 48271) % 2147483647) % to;
    const bits = ['a', 'b c', ' ', ' d', 'e ', '*', '_', '[x]', '(y)', '.', '- ', '>', '**', '_f_', '*g*', '&', '•', '"', '[', ']('];
    for (let k = 0; k < 6_000; k++) {
      const lines: Line[] = Array.from({ length: 1 + n(3) }, () => ({
        bullet: !n(3),
        runs: [{ text: 'q' }, ...Array.from({ length: n(5) }, () => ({ text: Array.from({ length: 1 + n(3) }, () => bits[n(bits.length)]).join(''), bold: !n(2), italic: !n(2) })), ...(n(4) ? [] : [{ text: 'li*n*k', href: 'https://l.example/_a_', bold: !n(2), italic: !n(2) }, { text: 'z' }])].slice(n(2)),
      }));
      const text = markedText(lines);
      expect(seen(letterHtml(text)), JSON.stringify([lines, text])).toEqual(wanted(lines));
      expect(seen(editorHtml(text)), JSON.stringify([lines, text])).toEqual(wanted(lines));
    }
  });
});
