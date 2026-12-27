import { z } from 'zod';
import { OWN_LABEL } from './mail-actions';

export const threadId = z.string().regex(/^\w{1,64}$/, 'not a conversation');
/** Never INBOX, TRASH and the like, which have actions of their own. */
export const labelId = z.string().regex(OWN_LABEL, 'not one of your labels');
