import { describe, expect, it } from 'vitest';
import { aboveQuote, plainDraft, typedText } from './draft-text';
import { letterHtml } from './letter';

describe('typedText', () => {
  it('reads what Gmail writes for plain text', () => {
    expect(typedText('<div dir="ltr">Hi Dana,<div><br></div><div>one&nbsp; two &amp; &lt;three&gt;</div><div>last<br></div></div>')).toBe('Hi Dana,\n\none  two & <three>\nlast');
    expect(typedText('<div dir="ltr"><a href="http://acme.example/" target="_blank" rel="noreferrer">acme.example</a></div>')).toBe('acme.example');
    expect(typedText('<div dir="ltr"><a href="http://acme.example/">acme.example</a> <a href="mailto:a@b.co">a@b.co</a></div>')).toBe('acme.example a@b.co');
    expect(typedText('')).toBe('');
  });
  it('turns simple formatting into marks', () => {
    expect(typedText('<div dir="ltr">We offer <b>gold tier</b> and <i>more</i><ul><li>a booth</li><li><a href="https://a.example/x_y">words</a></li></ul></div>')).toBe('We offer *gold tier* and _more_\n- a booth\n- [words](https://a.example/x_y)');
  });
  it('gets back everything SPARK can write', () => {
    for (const text of ['Hi *you*,\n\nsee _this_\nand [that](https://a.example/b_c)', 'https://a.example/a_b.', '- one\n- *two*', 'a < b & "c"', "it's 5 * 3"]) expect(typedText(letterHtml(text))).toBe(text);
  });
  it('keeps bold inside a word, and typed stars', () => {
    for (const html of ['half<b>way</b>there', 'typed *stars*', '<b>a</b>*b* _c_']) {
      const text = typedText(html);
      expect(letterHtml(text!).replace(/<\/?p[^>]*>/g, '')).toBe(html);
    }
  });
  it('leaves alone what would be lost', () => {
    for (const html of [
      '<span style="color:red">Red</span>', '<font size="4">Big</font>', '<table><tr><td>1</td></tr></table>', '<img src="cid:x">', '<ol><li>one</li></ol>', '<u>under</u>', '<h1>Big</h1>',
      '<ul><li>a<ul><li>b</li></ul></li></ul>', '<div style="text-align:center">mid</div>', '<a href="javascript:x">y</a>', '<a href="https://a.example" style="color:red">y</a>', '&unknown;',
    ]) expect(typedText(html), html).toBeNull();
  });
});

it('takes plain text only when it stays plain', () => {
  expect(plainDraft('Hi,\n\n- one\n- two')).toBe('Hi,\n\n- one\n- two');
  expect(plainDraft('typed *stars*')).toBeNull();
});

describe('aboveQuote', () => {
  const under = (s: string) => `<div dir="ltr">Sure</div><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">On Monday Dana wrote:<br></div><blockquote class="gmail_quote" style="margin:0">${s}</blockquote></div>\r\n`;
  it('drops an untouched quote, and nothing else', () => {
    expect(aboveQuote(under('<p>What does\n it cost?</p>'), ['<div>What does it <b>cost</b>?</div>'])).toBe('<div dir="ltr">Sure</div>');
    expect(aboveQuote('<div>Sure</div>', [])).toBe('<div>Sure</div>');
  });
  it('gives up when someone wrote in or under it, or it is another email', () => {
    expect(aboveQuote(under('What does it cost? <div>500</div>'), ['What does it cost?'])).toBeNull();
    expect(aboveQuote(`${under('What does it cost?')}<div>Also this</div>`, ['What does it cost?'])).toBeNull();
    expect(aboveQuote(under('What does it cost?'), ['Never mind'])).toBeNull();
  });
});
