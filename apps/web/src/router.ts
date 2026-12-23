import type { UserRole } from '@visionflow/shared'
import { createRouter, createWebHistory, type RouteLocationRaw } from 'vue-router'
import { HOME_BY_ROLE } from './config/navigation'
import { safeRedirect } from './lib/safeRedirect'
import { useAuthStore } from './stores/auth'

declare module 'vue-router' {
  interface RouteMeta {
    /** Open without logging in. Every other page needs a logged-in user. */
    public?: boolean
    /** Only these roles may open the page. Omitted = every logged-in role. */
    roles?: UserRole[]
    /** app = sidebar/bottom bar (default), auth = centered card, blank = page only. */
    layout?: 'app' | 'auth' | 'blank'
    /** Page title in the top bar and the browser tab. */
    title?: string
  }
}

const placeholder = () => import('./modules/shell/PlaceholderPage.vue')

/** `() => import(...)` downloads a page only when the user opens it. */
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    // Public
    {
      path: '/login',
      name: 'login',
      component: () => import('./modules/auth/LoginPage.vue'),
      meta: { public: true, layout: 'auth', title: 'Đăng nhập' },
    },
    {
      path: '/status',
      name: 'status',
      component: () => import('./modules/health/HealthPage.vue'),
      meta: { public: true, layout: 'blank', title: 'Trạng thái hệ thống' },
    },

    // "/" sends each role to its own home page (see the guard below).
    { path: '/', name: 'home', component: placeholder },

    // Admin (#9)
    {
      path: '/admin',
      name: 'admin',
      component: () => import('./modules/admin/AdminPage.vue'),
      meta: { roles: ['admin'], title: 'Quản trị' },
    },

    // Doctor (#12, #13)
    {
      path: '/dashboard',
      name: 'doctor-dashboard',
      component: placeholder,
      meta: { roles: ['doctor'], title: 'Tổng quan' },
    },
    {
      path: '/patients',
      name: 'patients',
      component: () => import('./modules/patients/PatientsPage.vue'),
      meta: { roles: ['doctor'], title: 'Bệnh nhân' },
    },
    {
      path: '/exercises',
      name: 'exercises',
      component: () => import('./modules/exercises/ExercisesPage.vue'),
      meta: { roles: ['doctor'], title: 'Bài tập' },
    },

    // Patient (#13)
    {
      path: '/my-exercises',
      name: 'my-exercises',
      component: () => import('./modules/assignments/AssignmentsPage.vue'),
      meta: { roles: ['patient'], title: 'Bài tập của tôi' },
    },

    // Doctor and patient
    {
      path: '/history',
      name: 'session-history',
      component: placeholder,
      meta: { roles: ['doctor', 'patient'], title: 'Lịch sử phiên tập' },
    },
    {
      // #16: pre-session setup, then Live Studio.
      path: '/sessions',
      name: 'session',
      component: () => import('./modules/sessions/SessionsPage.vue'),
      meta: { roles: ['doctor', 'patient'], title: 'Phiên tập' },
    },

    // Errors
    {
      path: '/403',
      name: 'forbidden',
      component: () => import('./modules/shell/ForbiddenPage.vue'),
      meta: { title: 'Không có quyền truy cập' },
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('./modules/shell/NotFoundPage.vue'),
      meta: { public: true, layout: 'blank', title: 'Không tìm thấy trang' },
    },
  ],
})

function homeFor(role: UserRole): RouteLocationRaw {
  return { name: HOME_BY_ROLE[role] }
}

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  await auth.ensureLoaded()
  const user = auth.user

  // A logged-in user has nothing to do on the login page.
  if (to.name === 'login' && user) return safeRedirect(to.query.redirect) ?? homeFor(user.role)
  if (to.meta.public) return true

  if (!user) return { name: 'login', query: { redirect: to.fullPath } }
  if (to.name === 'home') return homeFor(user.role)
  if (to.meta.roles && !to.meta.roles.includes(user.role)) return { name: 'forbidden' }
  return true
})

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · VisionFlow` : 'VisionFlow'
})
