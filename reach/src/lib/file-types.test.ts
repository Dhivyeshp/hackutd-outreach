import { describe, expect, it } from 'vitest';
import { cleanName, splitLinks, typeOf } from './file-types';

describe('chat files', () => {
  it('goes by the ending of the name, and refuses anything a browser could run', () => {
    expect(typeOf('Notes.PDF')).toBe('application/pdf');
    for (const bad of ['a.html', 'a.svg', 'a.js', 'a.exe', 'a.pdf.html', 'pdf', '']) expect(typeOf(bad)).toBeNull();
  });
  it('drops folders and invisible characters, and keeps the ending of a long name', () => {
    expect(cleanName('C:\\stuff\\notes\r\n.pdf')).toBe('notes.pdf');
    expect(cleanName(`../${'a'.repeat(300)}.docx`)).toBe(`${'a'.repeat(100)}.docx`);
  });
});

describe('links in a message', () => {
  it('names Google files and leaves punctuation outside', () => {
    expect(splitLinks('Notes: https://docs.google.com/document/d/1/edit. ok')).toEqual([
      { text: 'Notes: ' },
      { text: 'Google Doc', href: 'https://docs.google.com/document/d/1/edit' },
      { text: '. ok' },
    ]);
    expect(splitLinks('(https://acme.com)')[1]).toEqual({ text: 'acme.com', href: 'https://acme.com' });
  });
  it('only links to websites', () => {
    expect(splitLinks('javascript:alert(1) data:text/html,x')).toEqual([{ text: 'javascript:alert(1) data:text/html,x' }]);
  });
});
