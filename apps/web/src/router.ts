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
    /**
     * app = sidebar + bottom bar (default); focus = same without the mobile bottom bar, for
     * camera screens where a stray tap must not leave the session (pages opt in, e.g. #16);
     * auth = centered card; blank = page only.
     */
    layout?: 'app' | 'focus' | 'auth' | 'blank'
    /** Menu item to highlight on a sub-page, e.g. a patient's detail page → "patients". */
    nav?: string
    /** Page title in the top bar and the browser tab. */
    title?: string
  }
}

const placeholder = () => import('./modules/shell/PlaceholderPage.vue')

/** A MongoDB id in a URL: 24 hex characters. */
const ID = '[0-9a-f]{24}'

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
      path: '/',
      name: 'status',
      component: () => import('./modules/health/HealthPage.vue'),
      meta: { public: true, layout: 'blank', title: 'Trạng thái hệ thống' },
    },

    // Admin Dashboard (#9)
    {
      path: '/admin',
      name: 'admin',
      component: () => import('./modules/admin/AdminPage.vue'),
      meta: { roles: ['admin'], title: 'Quản trị' },
    },

    // Doctor Dashboard and patients (#12)
    {
      path: '/dashboard',
      name: 'doctor-dashboard',
      component: () => import('./modules/patients/DoctorDashboardPage.vue'),
      meta: { roles: ['doctor'], title: 'Tổng quan' },
    },
    {
      path: '/patients',
      name: 'patients',
      component: () => import('./modules/patients/PatientsPage.vue'),
      meta: { roles: ['doctor'], title: 'Bệnh nhân' },
    },
    {
      // (${ID}) = 24 hex characters, so a malformed id shows "not found" instead of calling the API.
      path: `/patients/:patientId(${ID})`,
      name: 'patient-detail',
      component: () => import('./modules/patients/PatientDetailPage.vue'),
      meta: { roles: ['doctor'], title: 'Hồ sơ bệnh nhân', nav: 'patients' },
    },

    // Exercise Library, Exercise Builder and Patient Dashboard (#13)
    {
      path: '/exercises',
      name: 'exercises',
      component: () => import('./modules/exercises/ExercisesPage.vue'),
      meta: { roles: ['doctor'], title: 'Bài tập' },
    },
    {
      path: '/exercises/new',
      name: 'exercise-create',
      component: () => import('./modules/exercises/ExerciseBuilderPage.vue'),
      meta: { roles: ['doctor'], title: 'Tạo bài tập', nav: 'exercises' },
    },
    {
      path: `/exercises/:exerciseId(${ID})/edit`,
      name: 'exercise-edit',
      component: () => import('./modules/exercises/ExerciseBuilderPage.vue'),
      meta: { roles: ['doctor'], title: 'Sửa bài tập', nav: 'exercises' },
    },
    {
      path: '/assignments',
      name: 'my-exercises',
      component: () => import('./modules/assignments/AssignmentsPage.vue'),
      meta: { roles: ['patient'], title: 'Bài tập của tôi' },
    },

    // Pre-session Setup, then Live Studio, of one assignment: /sessions?assignmentId=…
    {
      path: '/sessions',
      name: 'session',
      component: () => import('./modules/sessions/SessionsPage.vue'),
      meta: { roles: ['patient'], layout: 'focus', nav: 'my-exercises', title: 'Phiên tập' },
    },

    // Privacy & personal data (BRD §3.5): consents and deleting session data. Temporary page.
    {
      path: '/privacy',
      name: 'privacy',
      component: placeholder,
      meta: { roles: ['patient'], title: 'Dữ liệu & quyền riêng tư' },
    },

    // Progress analytics (BRD §3, §7 Dashboard & Analytics). Temporary page.
    {
      path: '/analytics',
      name: 'analytics',
      component: placeholder,
      meta: { roles: ['doctor'], title: 'Phân tích' },
    },

    // Temporary page so the menu matches the mockup. Session History comes in week 4.
    {
      path: '/history',
      name: 'session-history',
      component: placeholder,
      meta: { roles: ['doctor', 'patient'], title: 'Lịch sử phiên tập' },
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
  if (to.meta.roles && !to.meta.roles.includes(user.role)) return { name: 'forbidden' }
  return true
})

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · VisionFlow` : 'VisionFlow'
})
