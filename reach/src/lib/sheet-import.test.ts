import { describe, expect, it } from 'vitest';
import { matchPoc, nameFromEmail, splitContactCell } from './contact-cell';
import { guessMapping, importRows, parseCsv } from './csv-import';
import { normalizeStage } from './stage';

describe('splitContactCell', () => {
  it.each([
    ['jo.park@acme.com, li.wong@acme.com', [['jo.park@acme.com', ''], ['li.wong@acme.com', '']]],
    ['bill.fox@acme.com|| anna.lee@acme.com', [['bill.fox@acme.com', 'Bill Fox'], ['anna.lee@acme.com', 'Anna Lee']]],
    ['nina.kay@acme.com\nlou.reed@acme.com', [['nina.kay@acme.com', 'Nina Kay'], ['lou.reed@acme.com', 'Lou Reed']]],
    ['Marc Gibbs <Marc.Gibbs@acme.com> ', [['marc.gibbs@acme.com', 'Marc Gibbs']]],
    ['rita ade: rade@acme.com', [['rade@acme.com', 'rita ade']]],
    ['"lk@acme.com" <lk@acme.com> Laura Kay', [['lk@acme.com', 'Laura Kay']]],
    ['https://www.linkedin.com/in/janeb/, jane.brown@acme.com', [['jane.brown@acme.com', 'Jane Brown']]],
    ['reached out thru LinkedIn -> https://www.linkedin.com/in/x/. ', []],
    ['Bianca S ', []],
  ])('%j', (cell, want) => {
    expect(splitContactCell(cell).map((p) => [p.email, p.name])).toEqual(want);
  });
});

describe('nameFromEmail', () => {
  it('only guesses from a clear first.last', () => {
    expect(nameFromEmail('Maria.g.smith@x.com')).toBe('Maria Smith');
    for (const e of ['kkin7@x.com', 't.lee@x.com', 'campus.recruiting@x.com', 'sponsorship@x.com', 'jo.sims.h0zp@x.com']) expect(nameFromEmail(e)).toBe('');
  });
});

describe('normalizeStage', () => {
  it('reads the sheet statuses, trailing spaces and all', () => {
    expect(['Confirmed', 'Reached Out ', 'Ghosted', 'Interested', 'Rejected', 'Not interested', ''].map(normalizeStage)).toEqual([
      'CONFIRMED', 'REACHED_OUT', 'GHOSTED', 'INTERESTED', 'REJECTED', 'REJECTED', 'NEW',
    ]);
  });
  it('treats an unknown status as already contacted', () => {
    expect(normalizeStage('meeting friday')).toBe('REACHED_OUT');
  });
});

describe('matchPoc', () => {
  const people = [
    { name: 'Sam Rivera', email: 'sam@x.co' },
    { name: '', email: 'ana.diaz@x.co' },
    { name: 'Sam Ortiz', email: 'so@x.co' },
  ];
  it('matches full names, invited emails, and only unambiguous first names', () => {
    expect(matchPoc('sam  rivera', people)).toBe(people[0]);
    expect(matchPoc('Ana Diaz', people)).toBe(people[1]);
    expect(matchPoc('Sam', people)).toBeNull();
    expect(matchPoc('Sam Stone', people)).toBeNull();
    expect(matchPoc('', people)).toBeNull();
  });
});

describe('a pasted tracking sheet', () => {
  const sheet = [
    ['Company', 'Email/Contact', 'Assigned to', 'Notes', 'Status', 'Last follow-up', 'Notes', 'Next follow up', '', ''],
    ['2025 Sponsors'],
    ['Acme', 'jane.doe@acme.com, raj.rao@acme.com', 'Sam Rivera', 'old friend', 'Confirmed', 'April 6', 'call back', '5/12', '', 'junk'],
    ['Globex', '"nina.kay@globex.com\nlou.reed@globex.com"', 'Ana Diaz', '', '', '', '', ''],
    ['Initech', 'Bianca S', 'Ana Diaz'],
    ['Acme', 'jane.doe@acme.com', 'Ana Diaz', '', 'Ghosted'],
  ].map((r) => r.join('\t')).join('\n');
  const { headers, rows } = parseCsv(sheet);
  const mapping = guessMapping(headers, 'SPONSOR');

  it('matches every column without help', () => {
    expect(mapping).toMatchObject({ email: 'Email/Contact', company: 'Company', poc: 'Assigned to', stage: 'Status', notes: 'Notes', nextFollowUp: 'Next follow up', lastFollowUp: 'Last follow-up' });
    expect(mapping.verification).toBeUndefined();
    expect(headers).not.toContain('');
  });
  it('splits people, keeps POC and stage, skips headings, and reports rows with no address', () => {
    const r = importRows(rows, mapping, new Set(['lou.reed@globex.com']), 'SPONSOR');
    expect(r.contacts.map((c) => c.email)).toEqual(['jane.doe@acme.com', 'raj.rao@acme.com', 'nina.kay@globex.com']);
    expect(r.contacts[0]).toMatchObject({ company: 'Acme', name: 'Jane Doe', poc: 'Sam Rivera', stage: 'CONFIRMED', notes: 'old friend · call back', nextFollowUp: '5/12' });
    expect(r.contacts[2].stage).toBe('NEW');
    expect(r.known.map((c) => c.email)).toEqual(['lou.reed@globex.com']);
    expect(r.rejected).toHaveLength(1);
    expect(r.rejected[0].value).toContain('Bianca');
  });
});
