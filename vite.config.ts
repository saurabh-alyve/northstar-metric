import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The app talks to the backend API directly from the browser (auth + the MCP
// data endpoint, both CORS-enabled), so there is nothing to proxy.
export default defineConfig({
  plugins: [react()],
})
