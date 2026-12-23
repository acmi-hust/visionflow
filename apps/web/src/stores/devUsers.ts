import type { User, UserRole } from '@visionflow/shared'

/*
 * Development only, until #9 adds real login: fake users matching the seed accounts.
 * auth.ts imports this file only inside `if (import.meta.env.DEV)`, so it is left out of
 * the production build.
 */

const KEY = 'visionflow:dev-role'

function devUser(id: string, name: string, role: UserRole): User {
  return {
    id,
    name,
    role,
    email: `${role}@visionflow.local`,
    assignedDoctorId: role === 'patient' ? '000000000000000000000002' : null,
    createdAt: new Date(0),
  }
}

const DEV_USERS: Record<UserRole, User> = {
  admin: devUser('000000000000000000000001', 'Admin', 'admin'),
  doctor: devUser('000000000000000000000002', 'Demo Doctor', 'doctor'),
  patient: devUser('000000000000000000000003', 'Demo Patient 1', 'patient'),
}

/** Remembered per browser tab, so a reload keeps the chosen role. */
export function readDevUser(): User | null {
  const saved = sessionStorage.getItem(KEY)
  return saved && saved in DEV_USERS ? DEV_USERS[saved as UserRole] : null
}

export function saveDevRole(role: UserRole | null): User | null {
  if (role) sessionStorage.setItem(KEY, role)
  else sessionStorage.removeItem(KEY)
  return role ? DEV_USERS[role] : null
}
