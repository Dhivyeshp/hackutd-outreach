import { HttpError } from './http-error';

/** Set while a super admin looks at SPARK as someone else. Holds that person's id. */
export const VIEW_COOKIE = 'spark.view';

/**
 * What still loads while looking as someone else: outreach pages, which a super admin may open anyway. Their own Gmail,
 * their chats about it and anything added later stay shut. `push/recent` and `files` answer as the super admin.
 */
const OPEN = [/^\/api\/(contacts|admin|organizer)(\/|$)/, /^\/api\/(activity|notices|push\/recent)$/, /^\/api\/files\//];

/** Looking as someone else is for looking: nothing can be changed, and private mail can't be opened. */
export function assertViewAllows(req: Request): void {
  const viewing = (req.headers.get('cookie') ?? '').split(/;\s*/).some((c) => c.startsWith(`${VIEW_COOKIE}=`) && c.length > VIEW_COOKIE.length + 1);
  const { pathname } = new URL(req.url);
  if (!viewing || pathname === '/api/view') return;
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(403, "You're only looking, so nothing was changed. Stop viewing to do things as yourself", 'E_VIEW_ONLY');
  if (!OPEN.some((p) => p.test(pathname))) throw new HttpError(403, "This is their own Gmail, so it stays private", 'E_VIEW_PRIVATE');
}
