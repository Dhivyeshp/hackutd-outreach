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
    expect(waitReason(sender, { ...system, globalPaused: '' })).toBe('all sending is paused');
    expect(hardBlock({ ...sender, paused: true })).toBeNull();
  });
});

describe('jobHealth', () => {
  it('allows a couple of missed runs before raising it', () => {
    expect(jobHealth(null, 5)).toBe('never');
    expect(jobHealth(t(0), 5, new Date(t(0).getTime() + 14 * 60_000))).toBe('ok');
    expect(jobHealth(t(0), 5, t(1))).toBe('late');
  });
});
