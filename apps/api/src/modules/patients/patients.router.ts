import { ObjectId } from 'mongodb'
import { authedOs, requireRole } from '../../orpc'
import { getDoctorDashboard, getMyPatient, listMyPatients, updateMyPatient } from './patients.service'

/** Issue #12. Doctors only; the service limits every query to the caller's own patients. */
const doctorOnly = requireRole('doctor')

export const patientsRouter = {
  listMine: authedOs.patients.listMine
    .use(doctorOnly)
    .handler(({ context, input }) => listMyPatients(new ObjectId(context.user.id), input)),

  getById: authedOs.patients.getById
    .use(doctorOnly)
    .handler(({ context, input }) => getMyPatient(new ObjectId(context.user.id), input.id)),

  update: authedOs.patients.update
    .use(doctorOnly)
    .handler(({ context, input }) => updateMyPatient(new ObjectId(context.user.id), input.id, input.name)),

  dashboard: authedOs.patients.dashboard
    .use(doctorOnly)
    .handler(({ context }) => getDoctorDashboard(new ObjectId(context.user.id))),
}
