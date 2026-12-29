import { describe, expect, it } from 'vitest';
import { guessMapping, importRows, parseCsv } from './csv-import';
import { AUTO_KINDS, KINDS, isAuto, parseKind } from './kind';
import { GROUPS, STARTERS, companyKey, otherWays, vendorKey } from './logistics';
import { cleanLayout, toGrid } from './sheet-layout';
import { renderTemplate } from './template';

const bring = (csv: string, existing = new Set<string>()) => {
  const { headers, rows } = parseCsv(csv);
  const mapping = guessMapping(headers, 'LOGISTICS');
  return { mapping, ...importRows(rows, mapping, existing, 'LOGISTICS') };
};

describe('vendors', () => {
  it('are a team of their own that never sends automatically', () => {
    expect(KINDS.filter((k) => !isAuto(k))).toEqual(['LOGISTICS']);
    expect(AUTO_KINDS).not.toContain('LOGISTICS');
    expect([parseKind('LOGISTICS'), parseKind('nonsense'), parseKind(null)]).toEqual(['LOGISTICS', 'FACULTY', 'FACULTY']);
  });
  it('are the same company however it is written', () => {
    for (const name of ['Acme, Inc.', 'ACME', ' acme llc ', 'The Acme Co.', 'Acme Co, Inc.']) expect(companyKey(name)).toBe('acme');
    expect(companyKey('Acme Foods')).not.toBe('acme');
    expect(vendorKey({ company: 'Acme Inc', name: 'Jo ' })).toBe(vendorKey({ company: 'acme', name: 'jo' }));
  });
  it('can be reached by phone or through a form', () => {
    expect(otherWays('(469) 555-0100')).toMatchObject({ phone: '(469) 555-0100', link: '' });
    expect(otherWays('https://acme.example/contact')).toMatchObject({ phone: '', link: 'https://acme.example/contact' });
  });
  it.each(GROUPS)('start %s emails with nothing left to fill in', (g) => {
    const sender = { name: 'Sam', title: 'Logistics Lead', email: 'sam@example.org' };
    for (const text of [STARTERS[g].subject, STARTERS[g].body]) expect(renderTemplate(text, { name: '', company: 'Acme' }, sender)).not.toMatch(/\{\{|\[|undefined/);
    expect(renderTemplate(STARTERS[g].body, { name: '', company: 'Acme' }, sender)).toContain('Acme');
  });
});

describe('a sheet of vendors', () => {
  it('reads the food sheet', () => {
    const r = bring('Name,Restaurant Name,Price per Meal/Quote,Non Veg Meal,Contact Information,Additional Information\nJo,Taco Stand,$9,Chicken bowl,jo@taco.example,Delivers\nAl,Halal Place,$8,Gyro,(469) 555-0100,');
    expect(r.contacts).toHaveLength(2);
    expect(r.contacts[0]).toMatchObject({ company: 'Taco Stand', name: 'Jo', email: 'jo@taco.example', quote: '$9', item: 'Chicken bowl', notes: 'Delivers' });
    expect(r.contacts[1]).toMatchObject({ company: 'Halal Place', email: null, phone: '(469) 555-0100' });
  });
  it('reads the in-kind tracker, where a contact can be a form', () => {
    const r = bring('Company Name,Status,Contact,Website,HackUTD POC\nSnack Co,,hi@snack.example,snack.example,Kay\nDrink Co,,https://drink.example/form,,Kay');
    expect(r.contacts.map((c) => [c.company, c.email, c.website, c.poc])).toEqual([['Snack Co', 'hi@snack.example', 'snack.example', 'Kay'], ['Drink Co', null, 'https://drink.example/form', 'Kay']]);
  });
  it('reports a bare name instead of adding it, and adds nobody twice', () => {
    const csv = 'Vendor,Phone\nJust A Heading,\nAcme Inc,469-555-0100\nACME,469-555-0100';
    const r = bring(csv);
    expect(r.contacts.map((c) => c.company)).toEqual(['Acme Inc']);
    expect(JSON.stringify(r)).toContain('only a name');
    expect(bring(csv, new Set([vendorKey({ company: 'acme', name: '' })])).contacts).toEqual([]);
  });
  it('still needs an address for the other teams', () => {
    const { rows } = parseCsv('Company,Email\nAcme,469-555-0100');
    expect(importRows(rows, { company: 'Company', email: 'Email' }, new Set(), 'SPONSOR').contacts).toEqual([]);
  });
  it('keeps a list without an email column for vendors only', () => {
    const grid = toGrid('Vendor,Phone\nAcme,469-555-0100');
    const list = { title: '', kind: 'LOGISTICS', direction: 'down', headerAt: 1, first: 2, last: 2, fields: [{ field: 'company', at: [1] }, { field: 'phone', at: [2] }] } as never;
    expect(cleanLayout({ lists: [list], statuses: [] } as never, grid, 'LOGISTICS').lists).toHaveLength(1);
    expect(cleanLayout({ lists: [list], statuses: [] } as never, grid, 'SPONSOR').lists).toHaveLength(0);
  });
});
