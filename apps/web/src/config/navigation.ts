import type { UserRole } from '@visionflow/shared'
import { ClipboardList, Dumbbell, History, LayoutDashboard, UserCog, Users } from 'lucide-vue-next'
import type { Component } from 'vue'

export type NavItem = {
  label: string
  /** Route name, see router.ts. */
  to: string
  icon: Component
}

/**
 * The menu of each role, in display order. Sidebar (desktop), bottom bar and drawer (mobile)
 * all read from here. On mobile the first MOBILE_TAB_COUNT items become tabs and the rest
 * move into the "Thêm" drawer.
 */
export const NAV_BY_ROLE: Record<UserRole, NavItem[]> = {
  doctor: [
    { label: 'Tổng quan', to: 'doctor-dashboard', icon: LayoutDashboard },
    { label: 'Bệnh nhân', to: 'patients', icon: Users },
    { label: 'Bài tập', to: 'exercises', icon: Dumbbell },
    { label: 'Phiên tập', to: 'session-history', icon: History },
  ],
  patient: [
    { label: 'Bài tập của tôi', to: 'my-exercises', icon: ClipboardList },
    { label: 'Lịch sử tập', to: 'session-history', icon: History },
  ],
  admin: [{ label: 'Quản trị', to: 'admin', icon: UserCog }],
}

export const MOBILE_TAB_COUNT = 4

/** Where each role lands after login, or when it opens "/". */
export const HOME_BY_ROLE: Record<UserRole, string> = {
  doctor: 'doctor-dashboard',
  patient: 'my-exercises',
  admin: 'admin',
}

export const ROLE_LABEL: Record<UserRole, string> = {
  admin: 'Quản trị viên',
  doctor: 'Bác sĩ',
  patient: 'Bệnh nhân',
}
