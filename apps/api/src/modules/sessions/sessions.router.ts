import { ObjectId } from 'mongodb'
import { authedOs, requireRole } from '../../orpc'
import { completeSession, createSession, updateSessionConsent } from './sessions.service'

const patientOnly = requireRole('patient')

export const sessionsRouter = {
  create: authedOs.sessions.create
    .use(patientOnly)
    .handler(({ context, input }) => createSession(new ObjectId(context.user.id), input)),

  updateConsent: authedOs.sessions.updateConsent
    .use(patientOnly)
    .handler(({ context, input }) => updateSessionConsent(new ObjectId(context.user.id), input)),

  complete: authedOs.sessions.complete
    .use(patientOnly)
    .handler(({ context, input }) => completeSession(new ObjectId(context.user.id), input)),
}
