import { describe, expect, it } from 'vitest';
import { isPlainLetter, letterHtml, letterText } from './letter';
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
