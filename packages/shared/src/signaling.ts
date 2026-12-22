import { z } from 'zod'
import { idSchema } from './common'

/**
 * WebSocket messages that help two browsers find each other.
 * After that, video, audio and landmarks go directly over WebRTC, not through the server.
 */
export const clientSignalSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('join'), sessionId: idSchema }),
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('offer'), sdp: z.string() }),
  z.object({ type: z.literal('answer'), sdp: z.string() }),
  z.object({
    type: z.literal('ice_candidate'),
    candidate: z.string(),
    sdpMid: z.string().nullable(),
    sdpMLineIndex: z.int().nullable(),
  }),
])
export type ClientSignal = z.infer<typeof clientSignalSchema>

/** The server forwards offer/answer/ice_candidate unchanged and adds these events. */
export type ServerSignal =
  | Extract<ClientSignal, { type: 'offer' | 'answer' | 'ice_candidate' }>
  | { type: 'peer_joined' }
  | { type: 'peer_left' }
  | { type: 'error'; message: string }

/** Issue #10: add iceServers (GET /webrtc/ice-servers). */
export const signalingContract = {}
