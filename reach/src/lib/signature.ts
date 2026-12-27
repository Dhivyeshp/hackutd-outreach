import { getSetting, upsertSetting } from './settings';

export const MAX_SIGNATURE = 1_000;
const keyOf = (userId: string) => `signature:${userId}`;
export const signatureOf = async (userId: string) => (await getSetting(keyOf(userId))) ?? '';
export const setSignature = (userId: string, text: string) => upsertSetting(keyOf(userId), text);

/** Their signature under it, when the email was written with one showing. */
export async function signed(userId: string, text: string, sign: boolean): Promise<string> {
  const signature = sign ? await signatureOf(userId) : '';
  return signature ? `${text}\n\n--\n${signature}`.trimStart() : text;
}
