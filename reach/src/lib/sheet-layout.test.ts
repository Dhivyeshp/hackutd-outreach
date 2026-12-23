import { describe, expect, it } from 'vitest';
import { guessMapping, importRows, parseCsv } from './csv-import';
import { cleanLayout, countEmails, describeGrid, tidySheet, toGrid, type SheetList, type StatusMap } from './sheet-layout';

const list = (l: Partial<SheetList>): SheetList => ({ title: '', kind: 'SPONSOR', direction: 'down', headerAt: 1, first: 2, last: null, fields: [], companyRepeats: false, ...l });
const run = (text: string, lists: SheetList[], statuses: StatusMap = []) => {
  const { csv, mapping } = tidySheet(toGrid(text), lists, statuses);
  expect(guessMapping(parseCsv(csv).headers, 'SPONSOR').email).toBe(mapping.email);
  return importRows(parseCsv(csv).rows, mapping, new Set(), 'SPONSOR').contacts;
};

describe('tidySheet', () => {
  it('turns a sideways tracker into contacts', () => {
    const text = 'Tier\tGold\tSilver\tBasic\nCompany\tAcme\tGlobex\tInitech\nMain POC\tAna Diaz\tSam Lee\t\nCompany Contact\tjo.park@acme.com\tli@globex.com, mo@globex.com\t\nStatus\tSigned\tEmail Sent\t';
    const got = run(text, [list({ direction: 'across', fields: [{ field: 'company', at: [2] }, { field: 'poc', at: [3] }, { field: 'email', at: [4] }, { field: 'stage', at: [5] }, { field: 'notes', at: [1] }] })], [{ text: 'Email Sent', stage: 'REACHED_OUT' }]);
    expect(got.map((c) => [c.company, c.email, c.poc, c.stage, c.notes])).toEqual([
      ['Acme', 'jo.park@acme.com', 'Ana Diaz', 'CONFIRMED', 'Gold'],
      ['Globex', 'li@globex.com', 'Sam Lee', 'REACHED_OUT', 'Silver'],
      ['Globex', 'mo@globex.com', 'Sam Lee', 'REACHED_OUT', 'Silver'],
    ]);
  });

  it('carries the company down, but never from a lone heading', () => {
    const text = 'Company,Name,Email\nVerizon,Mo,mo@verizon.com\n,Di,di@verizon.com\nNew leads\n,Al,al@other.com';
    const got = run(text, [list({ companyRepeats: true, fields: [{ field: 'company', at: [1] }, { field: 'name', at: [2] }, { field: 'email', at: [3] }] })]);
    expect(got.map((c) => [c.company, c.name])).toEqual([['Verizon', 'Mo'], ['Verizon', 'Di'], ['', 'Al']]);
  });

  it('reads two stacked lists with different columns, and only the ones chosen', () => {
    const text = 'Our sponsors\n\nCompany,Email\nAcme,a@acme.com\n\nFirst,Last,Mail,Firm\nJo,Park,jo@globex.com,Globex';
    const a = list({ headerAt: 3, first: 4, last: 4, fields: [{ field: 'company', at: [1] }, { field: 'email', at: [2] }] });
    const b = list({ headerAt: 6, first: 7, last: 7, fields: [{ field: 'name', at: [1, 2] }, { field: 'email', at: [3] }, { field: 'company', at: [4] }] });
    expect(run(text, [a, b]).map((c) => [c.company, c.name, c.email])).toEqual([['Acme', '', 'a@acme.com'], ['Globex', 'Jo Park', 'jo@globex.com']]);
    expect(run(text, [b])).toHaveLength(1);
    expect(countEmails(toGrid(text), a)).toBe(1);
  });

  it('uses the status map, falls back to the safe side, and keeps long statuses as notes', () => {
    const text = 'Co,Email,Status\nA,a@a.com,Reach Out\nB,b@b.com,something odd\nC,c@c.com,met with them waiting on budget';
    const got = run(text, [list({ fields: [{ field: 'company', at: [1] }, { field: 'email', at: [2] }, { field: 'stage', at: [3] }] })], [{ text: 'reach out', stage: 'NEW' }, { text: 'met with them waiting on budget', stage: 'INTERESTED' }]);
    expect(got.map((c) => [c.stage, c.notes])).toEqual([['NEW', ''], ['REACHED_OUT', ''], ['INTERESTED', 'met with them waiting on budget']]);
  });

  it('returns nothing when no list is chosen', () => {
    expect(tidySheet(toGrid('a,b'), [], [])).toEqual({ csv: '', mapping: {} });
  });
});

describe('describeGrid', () => {
  it('hides addresses and phone numbers and keeps positions', () => {
    const out = describeGrid(toGrid('Company,,Contact\n\nAcme,,Jo <jo.park@acme.com> 469-555-0100\n2026-12-20 15:48,(469) 555-0100,+1 469.555.0100'));
    expect(out).toContain('R1: 1=Company | 3=Contact');
    expect(out).toContain('R3: 1=Acme | 3=Jo <[email]> [phone]');
    expect(out).toContain('R4: 1=2026-12-20 15:48 | 2=[phone] | 3=[phone]');
    expect(out).not.toMatch(/@|555/);
  });
});

describe('cleanLayout', () => {
  it('drops positions outside the sheet and lists with no email', () => {
    const grid = toGrid('Company,Email\nAcme,a@acme.com');
    const good = list({ last: 99, fields: [{ field: 'company', at: [1, 9] }, { field: 'email', at: [2] }, { field: 'poc', at: [7] }] });
    const { lists } = cleanLayout({ lists: [good, list({ fields: [{ field: 'email', at: [8] }] }), list({ first: 50, fields: [{ field: 'email', at: [2] }] })], statuses: [] }, grid);
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ last: 2, fields: [{ field: 'company', at: [1] }, { field: 'email', at: [2] }] });
  });
});
