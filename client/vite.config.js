import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_')
  const target = new URL(env.VITE_API_BASE_URL || '/api/v1', 'http://localhost:5000')
  const localApi =
    ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) &&
    target.pathname.replace(/\/$/, '') === '/api/v1'
  const proxy = { '/api/v1': { target: target.origin, changeOrigin: true } }

  return {
    // Use the browser's own host for dev cookies, including a phone on the local network.
    ...(localApi && {
      define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api/v1') },
      server: { proxy },
      preview: { proxy },
    }),
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react-markdown/') ||
              id.includes('node_modules/remark-') ||
              id.includes('node_modules/unified/') ||
              id.includes('node_modules/micromark') ||
              id.includes('node_modules/mdast-') ||
              id.includes('node_modules/hast-') ||
              id.includes('node_modules/vfile/')
            ) {
              return 'markdown-rendering'
            }
          },
        },
      },
    },
  }
})
