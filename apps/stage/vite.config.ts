import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ base: '/stage/', plugins: [react()], build: { outDir: 'dist', emptyOutDir: true, target: 'safari14', sourcemap: false } });
