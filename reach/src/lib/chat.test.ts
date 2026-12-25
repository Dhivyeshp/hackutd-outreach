import { describe, expect, it } from 'vitest';
import { splitTags, tagBeingTyped, taggedIds, whoToTell } from './chat';

const people = [{ id: 's', name: 'Sam' }, { id: 'sr', name: 'Sam Rivera' }, { id: 'k', name: 'Kim Tran' }, { id: 'k2', name: 'kim tran' }];

describe('tags', () => {
  it('prefers the longest name and ignores case', () => expect(taggedIds('hey @sam rivera, ok?', people)).toEqual(['sr']));
  it('tells everyone who shares the name', () => expect(taggedIds('@Kim Tran', people)).toEqual(['k', 'k2']));
  it('is not fooled by longer words or addresses', () => {
    expect(taggedIds('@Samuel knows', people)).toEqual([]);
    expect(taggedIds('write to x@sam please', people)).toEqual([]);
  });
  it('keeps every character of the message', () => {
    const body = 'cc @Sam and @Kim Tran!\n@nobody';
    expect(splitTags(body, people).map((p) => p.text).join('')).toBe(body);
  });
});

describe('who hears about a message', () => {
  it('tells tagged people, the POC and earlier writers once each, never the author', () =>
    expect(whoToTell({ authorId: 'a', tagged: ['b', 'a'], pocId: 'p', talking: ['b', 'c', 'a'] })).toEqual([
      { userId: 'b', tagged: true },
      { userId: 'p', tagged: false },
      { userId: 'c', tagged: false },
    ]));
});

describe('typing a tag', () => {
  it('sees the unfinished name before the cursor', () => expect(tagBeingTyped('ask @Kim T', 10)).toEqual({ from: 4, query: 'Kim T' }));
  it('leaves addresses alone', () => expect(tagBeingTyped('kim@acme', 8)).toBeNull());
});
