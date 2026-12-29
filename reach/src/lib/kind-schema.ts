import { z } from 'zod';
import { AUTO_KINDS, KINDS } from './kind';

export const kindSchema = z.enum(KINDS);
/** For anything that feeds the queue or turns it on and off. */
export const autoKindSchema = z.enum(AUTO_KINDS);
