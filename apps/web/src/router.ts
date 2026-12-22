import { createRouter, createWebHistory } from 'vue-router'

/** `() => import(...)` downloads a page only when the user opens it. */
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./modules/health/HealthPage.vue') },
    { path: '/login', component: () => import('./modules/auth/LoginPage.vue') },
    { path: '/admin', component: () => import('./modules/admin/AdminPage.vue') },
    { path: '/patients', component: () => import('./modules/patients/PatientsPage.vue') },
    { path: '/exercises', component: () => import('./modules/exercises/ExercisesPage.vue') },
    { path: '/assignments', component: () => import('./modules/assignments/AssignmentsPage.vue') },
    { path: '/sessions', component: () => import('./modules/sessions/SessionsPage.vue') },
  ],
})
