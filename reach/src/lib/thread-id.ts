import { z } from 'zod';

export const threadId = z.string().regex(/^\w{1,64}$/, 'not a conversation');
