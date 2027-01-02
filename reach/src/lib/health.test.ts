import { describe, expect, it } from 'vitest';
import { jobProblems } from './health';

// 10am in Dallas.
const now = new Date('2027-01-04T16:00:00Z');
const ago = (min: number) => now.getTime() - min * 60_000;
const fine = { called: ago(10), worked: ago(9) };

describe('jobProblems', () => {
  it('is quiet while both jobs work, and right after the release that started counting', () => {
    expect(jobProblems({ send: fine, track: fine }, now)).toEqual([]);
    expect(jobProblems({ send: { called: ago(10), worked: null }, track: fine }, now)).toEqual([]);
  });
  it('tells a scheduler that stopped calling from a job that runs and fails', () => {
    expect(jobProblems({ send: { called: ago(60), worked: ago(60) }, track: fine }, now)).toEqual([expect.stringMatching(/^Scheduled.*cron-job\.org/)]);
    expect(jobProblems({ send: fine, track: { called: ago(10), worked: ago(100) } }, now)).toEqual([expect.stringMatching(/^Reply checks are failing.*cron track failed/)]);
    expect(jobProblems({ send: { called: null, worked: null }, track: { called: null, worked: null } }, now)).toHaveLength(2);
  });
  it('allows a missed run, and the night', () => {
    expect(jobProblems({ send: { called: ago(40), worked: ago(40) }, track: { called: ago(80), worked: ago(80) } }, now)).toEqual([]);
    const evening = new Date('2027-01-04T00:45:00Z').getTime();
    const early = new Date('2027-01-04T14:20:00Z');
    expect(jobProblems({ send: { called: evening, worked: evening }, track: { called: evening, worked: evening } }, early)).toEqual([]);
  });
});
