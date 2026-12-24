import { ObjectId } from 'mongodb'
import { authedOs, requireRole } from '../../orpc'
import {
  confirmVideoUpload,
  createExercise,
  getExercise,
  listExercises,
  removeExercise,
  requestVideoUpload,
  updateExercise,
} from './exercises.service'

const doctorOnly = requireRole('doctor')
const me = (id: string) => new ObjectId(id)

export const exercisesRouter = {
  list: authedOs.exercises.list.use(doctorOnly).handler(({ context }) => listExercises(me(context.user.id))),

  getById: authedOs.exercises.getById
    .use(doctorOnly)
    .handler(({ context, input }) => getExercise(me(context.user.id), input.id)),

  create: authedOs.exercises.create
    .use(doctorOnly)
    .handler(({ context, input }) => createExercise(me(context.user.id), input)),

  update: authedOs.exercises.update
    .use(doctorOnly)
    .handler(({ context, input }) => updateExercise(me(context.user.id), input)),

  remove: authedOs.exercises.remove
    .use(doctorOnly)
    .handler(({ context, input }) => removeExercise(me(context.user.id), input.id)),

  requestVideoUpload: authedOs.exercises.requestVideoUpload
    .use(doctorOnly)
    .handler(({ context, input }) => requestVideoUpload(me(context.user.id), input.id)),

  confirmVideoUpload: authedOs.exercises.confirmVideoUpload
    .use(doctorOnly)
    .handler(({ context, input }) => confirmVideoUpload(me(context.user.id), input.id, input.objectKey)),
}
