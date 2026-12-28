import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  // benchmarks/ holds the Week 1 prototypes, which keep their own style.
  // apps/web/public/mediapipe/ holds MediaPipe files copied by apps/web/scripts/mediapipe-assets.ts.
  { ignores: ['**/dist/', '**/node_modules/', 'benchmarks/', 'apps/web/public/mediapipe/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  pluginVue.configs['flat/essential'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      globals: globals.browser,
      // Lets ESLint read the TypeScript inside <script setup lang="ts">.
      parserOptions: { parser: tseslint.parser },
    },
  },
)
