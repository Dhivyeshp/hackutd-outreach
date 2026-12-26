import { describe, expect, it } from 'vitest';
import { deliveryState, hardBlock, jobHealth, waitReason, type SenderState } from './delivery';

const t = (h: number) => new Date(Date.UTC(2026, 2, 1, h));
const sender: SenderState = { gmailConnected: true, disabled: false, paused: false, pausedReason: null, kindPaused: false, inWindow: true };
const system = { globalPaused: null, campaignActive: true };

describe('deliveryState', () => {
  it('says delivered only when a bounce check ran a day after sending', () => {
    const c = { status: 'SENT', sentAt: t(0) };
    expect(deliveryState(c, null)).toBe('accepted');
    expect(deliveryState(c, t(5))).toBe('accepted');
    expect(deliveryState(c, t(25))).toBe('delivered');
  });
  it('keeps emails a lead has not approved apart from ones that are going out', () => {
    expect(deliveryState({ status: 'IN_REVIEW', sentAt: null }, null)).toBe('review');
    expect(deliveryState({ status: 'QUEUED', sentAt: null }, null)).toBe('waiting');
  });
  it('has no state for contacts that were never queued', () => {
    expect(deliveryState({ status: 'PENDING', sentAt: null }, null)).toBeNull();
  });
});

describe('waitReason', () => {
  it('is silent when nothing is in the way', () => expect(waitReason(sender, system)).toBeNull());
  it('names the blocker', () => {
    expect(waitReason({ ...sender, gmailConnected: false }, system)).toMatch(/Gmail/);
    expect(waitReason({ ...sender, inWindow: false }, system)).toMatch(/8am/);
    expect(waitReason(sender, { ...system, globalPaused: '' })).toBe('automatic emails are off for everyone');
    expect(hardBlock({ ...sender, paused: true })).toBeNull();
  });
});

describe('jobHealth', () => {
  // 8am in Dallas is 14:00 UTC in winter.
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 1, 3, h, m));
  it('allows a couple of missed runs before raising it', () => {
    expect(jobHealth(null, 15)).toBe('never');
    expect(jobHealth(at(16), 15, at(16, 44))).toBe('ok');
    expect(jobHealth(at(16), 15, at(17))).toBe('late');
  });
  it('expects nothing overnight, but notices a job that has been dead for a day', () => {
    const evening = new Date(at(0, 45));
    expect(jobHealth(evening, 15, at(9))).toBe('ok');
    expect(jobHealth(evening, 15, at(14, 20))).toBe('ok');
    expect(jobHealth(evening, 15, at(15))).toBe('late');
    expect(jobHealth(at(1), 15, new Date(at(1).getTime() + 25 * 3_600_000))).toBe('late');
  });
});
