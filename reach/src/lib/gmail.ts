import { google, type gmail_v1 } from 'googleapis';
import { decryptSecret } from './crypto';
import { QUOTA_COST } from './limits';
import { backoffMs, classifyGmailError, type GmailErrorKind } from './safety';
import { stagingBlock } from './staging';

export class GmailError extends Error {
  constructor(
    public kind: GmailErrorKind,
    message: string,
  ) {
    super(message);
  }
}

const MAX_ATTEMPTS = 4;
/** Gmail takes bigger emails only through its upload address. */
const UPLOAD_OVER = 1_000_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Per-user Gmail client. Tracks estimated quota units; retries rate limits with jittered backoff. */
export class GmailClient {
  units = 0;

  private constructor(
    private readonly api: gmail_v1.Gmail,
    private readonly token: () => Promise<string | null | undefined>,
  ) {}

  static forRefreshToken(encryptedRefreshToken: string): GmailClient {
    const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
    auth.setCredentials({ refresh_token: decryptSecret(encryptedRefreshToken) });
    return new GmailClient(google.gmail({ version: 'v1', auth }), async () => (await auth.getAccessToken()).token);
  }

  /** Give the key back to Google, so it opens nothing any more, wherever a copy of it might be. Best effort. */
  static async revoke(encryptedRefreshToken: string): Promise<void> {
    try {
      const res = await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: decryptSecret(encryptedRefreshToken) }), signal: AbortSignal.timeout(8_000) });
      if (!res.ok) process.stderr.write(`gmail revoke: HTTP ${res.status}\n`);
    } catch (e) {
      process.stderr.write(`gmail revoke: ${e instanceof Error ? e.message : String(e)}\n`);
    }
  }

  /** This person's Google profile picture, if they have one. */
  async profilePicture(): Promise<{ data: ArrayBuffer; type: string } | null> {
    const signal = AbortSignal.timeout(8_000);
    const about = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${await this.token()}` }, signal });
    const { picture } = (about.ok ? await about.json() : {}) as { picture?: string };
    if (!picture || !/^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(picture)) return null;
    const res = await fetch(picture, { signal });
    const type = res.headers.get('content-type') ?? '';
    return res.ok && /^image\/(png|jpeg|webp|gif)$/.test(type) ? { data: await res.arrayBuffer(), type } : null;
  }

  private async call<T>(cost: number, fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      this.units += cost;
      try {
        return await fn();
      } catch (err) {
        const e = err as { message?: string };
        const kind = classifyGmailError(err as Parameters<typeof classifyGmailError>[0]);
        if (kind === 'rate_limit' && attempt < MAX_ATTEMPTS - 1) {
          await sleep(backoffMs(attempt));
          continue;
        }
        throw new GmailError(kind, e.message ?? 'Gmail request failed');
      }
    }
  }

  /** With a threadId the email joins that conversation instead of starting a new one. */
  async send(raw: string, threadId?: string): Promise<{ id: string; threadId: string }> {
    const blocked = stagingBlock(raw);
    if (blocked) throw new GmailError('other', blocked);
    const thread = threadId ? { threadId } : {};
    const big = raw.length > UPLOAD_OVER ? Buffer.from(raw, 'base64url').toString('utf8') : null;
    const res = await this.call(QUOTA_COST.send, () =>
      this.api.users.messages.send(big ? { userId: 'me', requestBody: thread, media: { mimeType: 'message/rfc822', body: big } } : { userId: 'me', requestBody: { raw, ...thread } }),
    );
    if (!res.data.id || !res.data.threadId) throw new GmailError('other', 'Gmail send returned no ids');
    return { id: res.data.id, threadId: res.data.threadId };
  }

  /** `everywhere` reads Spam and Trash too, whatever was searched for. */
  async listMessages(q: string, maxResults: number, pageToken?: string, everywhere = false, label?: string) {
    const res = await this.call(QUOTA_COST.messagesList, () =>
      this.api.users.messages.list({ userId: 'me', q, labelIds: label ? [label] : undefined, maxResults, pageToken, includeSpamTrash: everywhere || /\bin:(spam|trash)\b/.test(q) }),
    );
    return { messages: res.data.messages ?? [], nextPageToken: res.data.nextPageToken ?? undefined };
  }

  async getThread(id: string) {
    const res = await this.call(QUOTA_COST.threadsGet, () => this.api.users.threads.get({ userId: 'me', id, format: 'full' }));
    return res.data.messages ?? [];
  }

  /** Conversations for one folder or search, by when they STARTED, not by their newest email. Order them with `listMessages`. */
  async listThreads(q: string, maxResults: number, pageToken?: string, label?: string) {
    const res = await this.call(QUOTA_COST.threadsList, () => this.api.users.threads.list({ userId: 'me', q, labelIds: label ? [label] : undefined, maxResults, pageToken, includeSpamTrash: /\bin:(spam|trash)\b/.test(q) }));
    return { threads: res.data.threads ?? [], next: res.data.nextPageToken ?? null };
  }

  /** A conversation's senders, subject and labels, without its text. */
  async getThreadHeaders(id: string) {
    const res = await this.call(QUOTA_COST.threadsGet, () => this.api.users.threads.get({ userId: 'me', id, format: 'metadata', metadataHeaders: ['From', 'To', 'Subject'] }));
    return res.data;
  }

  /** Labels on every email in the conversation. Needs gmail.modify, like `binThread`. */
  async modifyThread(id: string, { add, remove }: { add?: string[]; remove?: string[] }): Promise<void> {
    await this.call(QUOTA_COST.threadsModify, () => this.api.users.threads.modify({ userId: 'me', id, requestBody: { addLabelIds: add, removeLabelIds: remove } }));
  }

  /** Into Trash, where Gmail keeps it for 30 days, or back out. */
  async binThread(id: string, to: 'trash' | 'untrash'): Promise<void> {
    await this.call(QUOTA_COST.threadsModify, () => this.api.users.threads[to]({ userId: 'me', id }));
  }

  /** Every label there is, Gmail's own like INBOX included. */
  async listLabels(): Promise<gmail_v1.Schema$Label[]> {
    const res = await this.call(QUOTA_COST.labelsList, () => this.api.users.labels.list({ userId: 'me' }));
    return res.data.labels ?? [];
  }

  /** A "/" in the name puts it under another label. Needs gmail.modify. */
  async createLabel(name: string): Promise<gmail_v1.Schema$Label> {
    const res = await this.call(QUOTA_COST.labelsCreate, () => this.api.users.labels.create({ userId: 'me', requestBody: { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' } }));
    return res.data;
  }

  /** Which draft each unsent email is: Gmail knows a draft by an id of its own. */
  async listDrafts(pageToken?: string, maxResults = 500) {
    const res = await this.call(QUOTA_COST.draftsList, () => this.api.users.drafts.list({ userId: 'me', maxResults, pageToken }));
    return { drafts: res.data.drafts ?? [], next: res.data.nextPageToken ?? undefined };
  }

  /** The email in a draft gets a new id each time anyone changes it. */
  async getDraft(id: string) {
    const res = await this.call(QUOTA_COST.draftsGet, () => this.api.users.drafts.get({ userId: 'me', id, format: 'full' }));
    return res.data.message ?? {};
  }

  /** A new draft, or with an id that one written over. Both need gmail.modify. */
  async putDraft(raw: string, { id, threadId }: { id?: string; threadId?: string }): Promise<{ id: string; version: string }> {
    const requestBody = { message: { raw, ...(threadId ? { threadId } : {}) } };
    const res = id
      ? await this.call(QUOTA_COST.draftsUpdate, () => this.api.users.drafts.update({ userId: 'me', id, requestBody }))
      : await this.call(QUOTA_COST.draftsCreate, () => this.api.users.drafts.create({ userId: 'me', requestBody }));
    if (!res.data.id || !res.data.message?.id) throw new GmailError('other', 'Gmail returned no draft');
    return { id: res.data.id, version: res.data.message.id };
  }

  /** For good: drafts don't go to Trash. */
  async deleteDraft(id: string): Promise<void> {
    await this.call(QUOTA_COST.draftsDelete, () => this.api.users.drafts.delete({ userId: 'me', id }));
  }

  /** The signature Gmail adds to new emails from this address, as HTML. */
  async signature(email: string): Promise<string> {
    const res = await this.call(QUOTA_COST.sendAsList, () => this.api.users.settings.sendAs.list({ userId: 'me' }));
    const all = res.data.sendAs ?? [];
    return (all.find((a) => a.sendAsEmail?.toLowerCase() === email.toLowerCase()) ?? all.find((a) => a.isPrimary))?.signature ?? '';
  }

  async inboxCounts(): Promise<{ total: number; unread: number }> {
    const res = await this.call(QUOTA_COST.labelsGet, () => this.api.users.labels.get({ userId: 'me', id: 'INBOX' }));
    return { total: res.data.threadsTotal ?? 0, unread: res.data.threadsUnread ?? 0 };
  }

  async getMessage(id: string) {
    const res = await this.call(QUOTA_COST.messagesGet, () => this.api.users.messages.get({ userId: 'me', id, format: 'full' }));
    return res.data;
  }

  /** Who one email is from and to, its subject and labels, without its text. */
  async getMessageHeaders(id: string) {
    const res = await this.call(QUOTA_COST.messagesGet, () => this.api.users.messages.get({ userId: 'me', id, format: 'metadata', metadataHeaders: ['From', 'To', 'Cc', 'Subject'] }));
    return res.data;
  }

  /** Marks this moment in the mailbox, to ask `addedSince` about later. */
  async historyId(): Promise<string> {
    const res = await this.call(QUOTA_COST.getProfile, () => this.api.users.getProfile({ userId: 'me' }));
    if (!res.data.historyId) throw new GmailError('other', 'Gmail returned no history id');
    return res.data.historyId;
  }

  /** What reached the inbox since then, oldest first. Null when that is too long ago for Gmail to know, usually over a week. */
  async addedSince(since: string): Promise<{ historyId: string; added: gmail_v1.Schema$Message[] } | null> {
    const added: gmail_v1.Schema$Message[] = [];
    let pageToken: string | undefined;
    try {
      for (let page = 0; ; page++) {
        const { data } = await this.call(QUOTA_COST.historyList, () => this.api.users.history.list({ userId: 'me', startHistoryId: since, historyTypes: ['messageAdded'], labelId: 'INBOX', maxResults: 500, pageToken }));
        added.push(...(data.history ?? []).flatMap((h) => (h.messagesAdded ?? []).flatMap((a) => (a.message ? [a.message] : []))));
        pageToken = data.nextPageToken ?? undefined;
        if (!pageToken || page === 4) return { historyId: data.historyId ?? since, added };
      }
    } catch (e) {
      if (e instanceof GmailError && /not found/i.test(e.message)) return null;
      throw e;
    }
  }

  /** One attached file, as base64url. */
  async getAttachment(messageId: string, id: string): Promise<string> {
    const res = await this.call(QUOTA_COST.attachmentsGet, () => this.api.users.messages.attachments.get({ userId: 'me', messageId, id }));
    return res.data.data ?? '';
  }
}
