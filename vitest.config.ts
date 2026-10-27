import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    globals: false,
    // endpoints.ts has no default environment and throws on import when
    // VITE_API_SERVER is unset, so tests supply one explicitly.
    env: { VITE_API_SERVER: 'dev', VITE_QUERY_MODE: 'sql' },
  },
})
