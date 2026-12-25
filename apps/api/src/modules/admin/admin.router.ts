import { authedOs, requireRole } from '../../orpc'
import { assignDoctor, createUser, listDoctors, listUsers } from './admin.service'

const adminOnly = requireRole('admin')

export const adminRouter = {
  listUsers: authedOs.admin.listUsers.use(adminOnly).handler(({ input }) => listUsers(input)),

  listDoctors: authedOs.admin.listDoctors.use(adminOnly).handler(() => listDoctors()),

  createUser: authedOs.admin.createUser.use(adminOnly).handler(({ input }) => createUser(input)),

  assignDoctor: authedOs.admin.assignDoctor.use(adminOnly).handler(({ input }) => assignDoctor(input)),
}
