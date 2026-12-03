import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

/**
 * Serve `/wasm/*.mjs` and `/wasm/*.wasm` directly from `public/wasm/` in dev
 * so `onnxruntime-web`'s dynamic `import('/wasm/...')` bypasses Vite's
 * `/public` ES-module transform restriction while `dist/wasm/` is still
 * copied verbatim during production builds.
 */
function onnxWasmDevPlugin(): Plugin {
  const wasmDir = path.resolve(__dirname, 'public/wasm');
  return {
    name: 'onnx-wasm-dev-middleware',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url;
        if (!rawUrl) return next();
        const pathname = rawUrl.split('?')[0];
        if (!pathname.startsWith('/wasm/')) return next();
        if (!pathname.endsWith('.mjs') && !pathname.endsWith('.wasm')) return next();

        const relName = pathname.slice('/wasm/'.length);
        if (!relName || relName.includes('/') || relName.includes('\\') || relName.includes('..')) {
          return next();
        }

        const filePath = path.join(wasmDir, relName);
        if (!fs.existsSync(filePath)) return next();

        res.statusCode = 200;
        res.setHeader(
          'Content-Type',
          pathname.endsWith('.mjs') ? 'application/javascript; charset=utf-8' : 'application/wasm'
        );
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), onnxWasmDevPlugin()],
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    host: true,
    watch: {
      ignored: ['**/public/wasm/**', '**/public/models/**'],
    },
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:8000',
        changeOrigin: true,
        secure: false,
        ws: true,
      },
      '/media': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:8000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('onnxruntime-web')) return 'vendor-onnx';
          if (id.includes('recharts') || id.includes('chart.js') || id.includes('react-chartjs-2') || id.includes('d3-')) {
            return 'vendor-charts';
          }
          if (id.includes('firebase')) return 'vendor-firebase';
          if (id.includes('framer-motion')) return 'vendor-motion';
          if (id.includes('lucide-react')) return 'vendor-icons';
          if (id.includes('react-dom') || id.includes('react-router-dom') || id.includes('/react/')) {
            return 'vendor-react';
          }
        },
      },
    },
  },
});
