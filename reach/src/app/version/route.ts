// Written once, when the site is built.
export const dynamic = 'force-static';

/** Which release is live, for pages that were open before it (lib/new-version.ts). */
export const GET = () => new Response(process.env.SPARK_BUILD ?? '', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
