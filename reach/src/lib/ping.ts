/** Slack and Discord both take a posted JSON message, in different shapes. Names and companies are typed by people, so markup is defused. */
export function pingBody(url: string, text: string): object {
  const host = new URL(url).hostname;
  return /(^|\.)discord(app)?\.com$/.test(host)
    ? { content: text, allowed_mentions: { parse: [] } }
    : { text: text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') };
}

/** Tell the team's Slack or Discord channel that someone was tagged. The message itself stays in SPARK. Never fails the chat. */
export async function pingTeam(o: { by: string; tagged: string[]; about: string; contactId: string }): Promise<void> {
  const url = process.env.CHAT_WEBHOOK_URL;
  if (!url || !o.tagged.length) return;
  const link = `${(process.env.NEXTAUTH_URL ?? '').replace(/\/$/, '')}/c/${o.contactId}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(pingBody(url, `${o.by} tagged ${o.tagged.join(' and ')} on ${o.about}: ${link}`)),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) process.stderr.write(`chat ping: HTTP ${res.status}\n`);
  } catch (e) {
    process.stderr.write(`chat ping: ${e instanceof Error ? e.message : String(e)}\n`);
  }
}
