import { getSetting, upsertSetting } from './settings';

const key = (userId: string) => `gmailScope:${userId}`;
/** What Google said someone agreed to, noted each time they connect Gmail. */
export const noteScope = (userId: string, granted: string) => upsertSetting(key(userId), granted);
/** Whoever connected before SPARK asked to change Gmail has no note, and hasn't agreed to it. */
export const mayTidy = async (userId: string) => !!(await getSetting(key(userId)))?.split(/\s+/).some((s) => s.endsWith('/auth/gmail.modify'));
