import { ObjectId } from 'mongodb'
import { authedOs, requireRole } from '../../orpc'
import { cancelAssignment, createAssignments, listAssignmentsForPatient, updateAssignment } from './assignments.service'

const doctorOnly = requireRole('doctor')

export const assignmentsRouter = {
  create: authedOs.assignments.create
    .use(doctorOnly)
    .handler(({ context, input }) => createAssignments(new ObjectId(context.user.id), input)),

  update: authedOs.assignments.update
    .use(doctorOnly)
    .handler(({ context, input }) => updateAssignment(new ObjectId(context.user.id), input)),

  cancel: authedOs.assignments.cancel
    .use(doctorOnly)
    .handler(({ context, input }) => cancelAssignment(new ObjectId(context.user.id), input.id)),

  listForPatient: authedOs.assignments.listForPatient
    .use(requireRole('patient'))
    .handler(({ context }) => listAssignmentsForPatient(new ObjectId(context.user.id))),
}
