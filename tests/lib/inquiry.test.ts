import { describe, expect, it } from 'vitest';
import {
  CATEGORIES, formPhotoInfo, formPhotoPath, formUrl, hasNewVideo, isNumber, newKey, newStaffCode, outcomeText, parseFormPath,
  paperCheck, parseInquiry, parseStaffPath, parseStubPath, parseVideo, queueOrder, readNumber, sizeText, staffUrl, stubUrl, videoKind, videoPath,
} from '../../src/lib/inquiry';

// Invented data only.
const M = 'testmeet-ab12';
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

describe('form numbers', () => {
  it('reads what staff type', () => {
    expect(readNumber('142')).toBe('0142');
    expect(readNumber(' #0142 ')).toBe('0142');
    expect(readNumber('9999')).toBe('9999');
    expect(readNumber('0')).toBeNull();
    expect(readNumber('12345')).toBeNull();
    expect(readNumber('14a')).toBeNull();
    expect(isNumber('0000')).toBe(false);
  });
});

describe('links', () => {
  it('round-trips the form, stub and staff links', () => {
    expect(formUrl(M, '0142')).toBe('https://scorecards.unitedclubgymnastics.org/#/i/testmeet-ab12/0142');
    expect(parseFormPath(formUrl(M, '0142'))).toEqual({ meetId: M, number: '0142' });
    expect(parseFormPath('/i/testmeet-ab12/0142')).toEqual({ meetId: M, number: '0142' });
    expect(parseStubPath(stubUrl(M, '0142', 'k7q2zz'))).toEqual({ meetId: M, number: '0142', key: 'k7q2zz' });
    expect(parseStaffPath(staffUrl(M, 'abcdefgh1234'))).toEqual({ meetId: M, code: 'abcdefgh1234' });
  });

  it('rejects anything else', () => {
    expect(parseFormPath('/i/m/142')).toBeNull();
    expect(parseFormPath('/i/m/0000')).toBeNull();
    expect(parseStubPath('/v/m/0142')).toBeNull();
    expect(parseStubPath('/v/m/0142-SHORT')).toBeNull();
    expect(parseStaffPath('/staff/m/short')).toBeNull();
    expect(parseFormPath('/i/%E0%A4%A/0142')).toBeNull();
  });

  it('makes keys and codes of the right shape', () => {
    expect(newKey()).toMatch(/^[a-z0-9]{6}$/);
    expect(newStaffCode()).toMatch(/^[a-z0-9]{12}$/);
    expect(newKey(seq(0))).toBe('aaaaaa');
  });
});

describe('categories', () => {
  it('follow each paper form', () => {
    expect(CATEGORIES.WAG).toEqual(['Start Value', 'Neutral Deductions', 'Score Range', 'Falls or Unusual Occurrences']);
    expect(CATEGORIES.TNT).toContain('Routine DD');
    expect(CATEGORIES.MAG).toContain('Bonus');
  });
});

describe('stored inquiries', () => {
  it('tolerates junk', () => {
    const i = parseInquiry('0142', { status: 'weird', discipline: 'XX', categories: ['Start Value', 3], athlete: 7 });
    expect(i.status).toBe('judge');
    expect(i.discipline).toBe('WAG');
    expect(i.categories).toEqual(['Start Value']);
    expect(i.athlete).toBe('');
    expect(parseInquiry('0142', null).number).toBe('0142');
  });

  it('reads Firestore timestamps', () => {
    const at = new Date('2027-04-09T19:06:00Z');
    expect(parseInquiry('0142', { judgeDoneAt: { toDate: () => at } }).judgeDoneAt).toEqual(at);
  });

  it('says what the outcome was', () => {
    expect(outcomeText({ outcome: 'changed', oldScore: '8.950', newScore: '9.150' })).toBe('Score changed 8.950 → 9.150');
    expect(outcomeText({ outcome: 'changed', oldScore: '', newScore: '' })).toBe('Score changed');
    expect(outcomeText({ outcome: 'nochange', oldScore: '', newScore: '' })).toBe('No change');
    expect(outcomeText({ outcome: '', oldScore: '', newScore: '' })).toBe('');
  });

  it('orders the queue', () => {
    const t = (h: number) => new Date(Date.UTC(2027, 3, 9, h));
    const list = [
      parseInquiry('0003', { status: 'scoring', judgeDoneAt: t(15) }),
      parseInquiry('0001', { status: 'scoring', judgeDoneAt: t(14) }),
      parseInquiry('0002', { status: 'done', closedAt: t(13) }),
      parseInquiry('0004', { status: 'done', closedAt: t(16) }),
      parseInquiry('0005', { status: 'judge', checkedInAt: t(12) }),
    ];
    expect(queueOrder(list, 'scoring').map((i) => i.number)).toEqual(['0001', '0003']);
    expect(queueOrder(list, 'done').map((i) => i.number)).toEqual(['0004', '0002']);
    expect(queueOrder(list, 'judge').map((i) => i.number)).toEqual(['0005']);
  });
});

describe('videos', () => {
  const v = (h: number) => parseVideo(`v${h}`, { number: '0142', path: 'inquiries/x', at: new Date(Date.UTC(2027, 3, 9, h)) })!;

  it('flags a video added after staff last looked', () => {
    expect(hasNewVideo(null, [])).toBe(false);
    expect(hasNewVideo(null, [v(14)])).toBe(true);
    expect(hasNewVideo({ videosSeenAt: new Date(Date.UTC(2027, 3, 9, 15)) }, [v(14)])).toBe(false);
    expect(hasNewVideo({ videosSeenAt: new Date(Date.UTC(2027, 3, 9, 15)) }, [v(14), v(16)])).toBe(true);
  });

  it('skips a malformed video record', () => {
    expect(parseVideo('x', { number: '12', path: 'p' })).toBeNull();
    expect(parseVideo('x', { number: '0142' })).toBeNull();
  });

  it('knows a phone video by its type or name', () => {
    expect(videoKind({ name: 'IMG_4417.MOV', type: 'video/quicktime' })).toEqual({ ext: 'mov', contentType: 'video/quicktime' });
    expect(videoKind({ name: 'clip.MP4', type: '' })).toEqual({ ext: 'mp4', contentType: 'video/mp4' });
    expect(videoKind({ name: 'odd', type: 'video/x-matroska' })).toEqual({ ext: 'mp4', contentType: 'video/x-matroska' });
  });

  it('names files so they sort by time and never collide', () => {
    const at = new Date('2027-04-09T19:06:05.123Z');
    expect(videoPath(M, '0142', 'k7q2zz', 'mov', at, seq(0.5))).toBe('inquiries/testmeet-ab12/0142/videos/k7q2zz/20270409T190605Z-ssssss.mov');
    const p = formPhotoPath(M, '0142', 'final', at, seq(0));
    expect(p).toBe('inquiries/testmeet-ab12/0142/form/final-20270409T190605Z-aaaaaa.jpg');
    expect(formPhotoInfo(p.split('/').pop()!)).toEqual({ stage: 'final', at: new Date('2027-04-09T19:06:05Z') });
    expect(formPhotoInfo('other.jpg')).toBeNull();
  });

  it('writes sizes plainly', () => {
    expect(sizeText(340 * 1024 * 1024)).toBe('340 MB');
    expect(sizeText(1.5 * 1024 ** 3)).toBe('1.5 GB');
    expect(sizeText(100)).toBe('1 KB');
  });
});

describe('form number blocks (MAG 1xxx, WAG 2xxx, T&T 3xxx)', () => {
  it('starts each discipline at its own block', async () => {
    const { nextNumber } = await import('../../src/lib/inquiry');
    expect(nextNumber('MAG', [])).toBe(1001);
    expect(nextNumber('WAG', [])).toBe(2001);
    expect(nextNumber('TNT', [])).toBe(3001);
  });
  it('carries on after the highest printed in the block, ignoring old 0xxx numbers', async () => {
    const { nextNumber } = await import('../../src/lib/inquiry');
    expect(nextNumber('WAG', ['0001', '0142', '2001', '2050'])).toBe(2051);
    expect(nextNumber('MAG', ['0143'])).toBe(1001);
  });
  it('keeps numbers inside their block', async () => {
    const { inBlock } = await import('../../src/lib/inquiry');
    expect(inBlock('MAG', 1001)).toBe(true);
    expect(inBlock('MAG', 1999)).toBe(true);
    expect(inBlock('MAG', 2000)).toBe(false);
    expect(inBlock('WAG', 1500)).toBe(false);
    expect(inBlock('TNT', 3000)).toBe(false);
    expect(inBlock('TNT', 3999)).toBe(true);
  });
});

describe('paper check', () => {
  it('lists each session’s handled inquiries by number, counts the signed ones and names what is still open', () => {
    const at = new Date('2027-04-10T18:00:00Z');
    const s1 = { sessionId: 's1', sessionTitle: 'Session 1 – Green' };
    const list = [
      parseInquiry('2003', { ...s1, status: 'done' }),
      parseInquiry('3001', { sessionId: 's10', sessionTitle: 'Session 10 – Green', status: 'done', paperSignedAt: at, paperSignedBy: 'Lee' }),
      parseInquiry('2001', { ...s1, status: 'done', paperSignedAt: at }),
      parseInquiry('2002', { ...s1, status: 'scoring' }),
      parseInquiry('1001', { sessionId: 's2', sessionTitle: 'Session 2 – Green', status: 'judge' }),
    ];
    const r = paperCheck(list);
    expect(r.map((s) => s.sessionId)).toEqual(['s1', 's2', 's10']);
    expect(r[0].handled.map((i) => i.number)).toEqual(['2001', '2003']);
    expect(r[0].signed).toBe(1);
    expect(r[0].open.map((i) => i.number)).toEqual(['2002']);
    expect(r[2].handled[0].paperSignedBy).toBe('Lee');
  });
});
