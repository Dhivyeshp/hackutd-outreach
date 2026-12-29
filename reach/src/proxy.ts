import { NextResponse, type NextRequest } from 'next/server';
import { needsApp, openToBrowsers } from '@/lib/app-only';

/** The inbox and everything behind it only open in the SPARK app. New pages are covered without being listed. */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (openToBrowsers(pathname) || !needsApp(req.headers.get('user-agent'))) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ success: false, error: 'SPARK only works in the app now. Open it on your computer', code: 'E_APP_ONLY' }, { status: 403 });
  return NextResponse.redirect(new URL('/', req.url));
}

// Not for the site's own files: scripts, icons, pictures and the service worker.
export const config = { matcher: ['/((?!_next/|_vercel/|version$|brand/|icons/|sw\\.js$|manifest\\.webmanifest$|icon\\.svg$|apple-icon\\.png$|favicon\\.ico$).*)'] };
