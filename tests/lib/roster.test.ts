import { describe, expect, it } from 'vitest';
import { rosterFromPublicSheet, searchRoster } from '../../src/lib/roster';

// Invented data only, in the shape Lineups publishes (src/lib/public-sheets.ts).
const doc = (input: unknown, title = 'Session 4 – Blue') => ({ v: 1, title, input: JSON.stringify(input) });

const wag = doc({
  type: 'artistic', id: 's4-blue', name: 'Session 4', location: 'Blue',
  input: {
    session: { discipline: 'WAG' },
    squads: [
      { letter: 'C', groups: [{ clubName: 'Lakeview University', order: { UB: [{ id: 'p1', name: 'Jordan Ellis' }], VT: [{ id: 'p1', name: 'Jordan Ellis' }, { id: 'p2', name: 'Zoë Brand' }] } }] },
      { letter: 'D', groups: [{ clubName: 'Coastal State', order: { FX: [{ id: 'p3', name: 'Ellis Moreno' }] } }] },
    ],
  },
});

const tnt = doc({
  type: 'tnt', id: 't1-purple', name: 'Session 1', location: 'Purple',
  input: {
    squads: [{ letter: 'A', order: { TU: [{ name: 'Ava Lindqvist', clubName: 'Pine Ridge' }], TR: [{ name: 'Ava Lindqvist', clubName: 'Pine Ridge' }] } }],
    flights: [{ name: 'Flight 1', pairs: [{ names: 'Ava Lindqvist & Mo Diaz', clubs: 'Pine Ridge' }] }],
  },
}, 'Session 1 – Purple');

describe('reading a published sheet', () => {
  it('lists each artistic athlete once, with every scorecard in event order', () => {
    const r = rosterFromPublicSheet('s4-blue', wag);
    const jordan = r.find((e) => e.name === 'Jordan Ellis')!;
    expect(jordan).toMatchObject({ club: 'Lakeview University', sessionId: 's4-blue', sessionTitle: 'Session 4 – Blue', discipline: 'WAG' });
    expect(jordan.sheets).toEqual([{ event: 'VT', squad: 'C' }, { event: 'UB', squad: 'C' }]);
    expect(r).toHaveLength(3);
  });

  it('reads T&T squads and synchro flights', () => {
    const r = rosterFromPublicSheet('t1-purple', tnt);
    expect(r.find((e) => e.name === 'Ava Lindqvist')!.sheets).toEqual([{ event: 'TR', squad: 'A' }, { event: 'TU', squad: 'A' }]);
    expect(r.find((e) => e.name.includes('&'))!.sheets).toEqual([{ event: 'SY', squad: 'Flight 1' }]);
    expect(r.every((e) => e.discipline === 'TNT')).toBe(true);
  });

  it('gives nothing for a missing, newer or broken document', () => {
    expect(rosterFromPublicSheet('x', null)).toEqual([]);
    expect(rosterFromPublicSheet('x', { v: 2, title: 't', input: '{}' })).toEqual([]);
    expect(rosterFromPublicSheet('x', { v: 1, title: 't', input: '{not json' })).toEqual([]);
    expect(rosterFromPublicSheet('x', doc({ type: 'artistic', input: { squads: 'nope' } }))).toEqual([]);
  });
});

describe('searching', () => {
  const all = [...rosterFromPublicSheet('s4-blue', wag), ...rosterFromPublicSheet('t1-purple', tnt)];

  it('needs two letters', () => {
    expect(searchRoster(all, 'e')).toEqual([]);
  });

  it('matches the start of a first name, last name or club word; names first', () => {
    expect(searchRoster(all, 'ell').map((e) => e.name)).toEqual(['Ellis Moreno', 'Jordan Ellis']);
    expect(searchRoster(all, 'lakeview').map((e) => e.name)).toEqual(['Jordan Ellis', 'Zoë Brand']);
    expect(searchRoster(all, 'jordan lake').map((e) => e.name)).toEqual(['Jordan Ellis']);
    expect(searchRoster(all, 'zoe').map((e) => e.name)).toEqual(['Zoë Brand']);
  });

  it('can keep to the form’s discipline', () => {
    expect(searchRoster(all, 'ava', 'WAG')).toEqual([]);
    expect(searchRoster(all, 'ava', 'TNT')).toHaveLength(2);
  });
});
