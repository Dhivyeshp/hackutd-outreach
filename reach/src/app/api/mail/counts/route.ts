import { requireUser } from '@/lib/auth';
import { handle, ok } from '@/lib/http';
import { countsFor } from '@/lib/inbox';

export const GET = handle(async () => ok(await countsFor(await requireUser())));
