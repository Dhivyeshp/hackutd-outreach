import { describe, expect, it } from 'vitest';
import { htmlToText } from './html';
import { isPlainLetter, letterHtml, signedHtml } from './letter';
import { safeSignature } from './signature-html';

const GMAIL = '<div dir="ltr"><table cellpadding="0" style="border-collapse:collapse"><tbody><tr><td style="border-right:1px solid #ccc;padding-right:12px"><img src="https://ci3.googleusercontent.com/mail-sig/AbC-1" width="96" height="80" alt=""></td><td style="font-family:&quot;Trebuchet MS&quot;"><b>Kim Tran</b><br><b>Industry Lead at HackUTD</b><br>The University of Texas at Dallas<br><a href="mailto:kim@acmutd.co" target="_blank">kim@acmutd.co</a></td></tr></tbody></table></div>';

describe('a signature from Gmail', () => {
  it('keeps the logo, the line beside it, bold and links', () => {
    expect(safeSignature(GMAIL)).toBe(GMAIL.replace(' target="_blank"', ''));
    expect(htmlToText(safeSignature(GMAIL))).toBe('Kim Tran\nIndustry Lead at HackUTD\nThe University of Texas at Dallas\nkim@acmutd.co');
  });
  it('drops anything that runs, loads or reaches outside it', () => {
    const bad = '<script>x()</script><style>*{}</style><iframe src="https://e.example"></iframe><form><input></form><img src="x" onerror="x()"><img src="https://a.example/a.png" onload=x()><a href="java&#115;cript:x()" onclick="x()">Hi</a><p style="background:url(https://e.example)">There</p><!-- <b> -->';
    expect(safeSignature(bad)).toBe('<img src="https://a.example/a.png"><a>Hi</a><p>There</p>');
  });
  it('closes what was left open and ignores what was never opened', () => {
    expect(safeSignature('</div></blockquote><div><b>Kim</div> < 3<td title=\'a"b\'>x')).toBe('<div><b>Kim</b></div> &lt; 3<td title="a&quot;b">x</td>');
  });
  it('counts an empty one as none', () => {
    expect(['', '<div dir="ltr"><br></div>', '<div>&nbsp;</div>'].map(safeSignature)).toEqual(['', '', '']);
  });
  it('is shown with its formatting after sending', () => {
    expect([isPlainLetter(letterHtml('Hi')), isPlainLetter(signedHtml(letterHtml('Hi'), 'Kim'))]).toEqual([true, false]);
  });
});
