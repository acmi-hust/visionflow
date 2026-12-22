import { z } from 'zod'

/** MongoDB ObjectId as it travels over the API: a 24-character hex string. */
export const idSchema = z.string().regex(/^[0-9a-f]{24}$/, 'Invalid id')

export const handSchema = z.enum(['left', 'right'])
export type Hand = z.infer<typeof handSchema>
