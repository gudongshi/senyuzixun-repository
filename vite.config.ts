import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// ⚠️ PWA 暂时关闭 — 缓存导致线上调试停滞，开发完再启用 import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [
    react(),
    // ⚠️ PWA 已关闭。恢复时在此处加回 VitePWA({...}) 配置
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // 服务器配置
  server: {
    host: true,           // 允许外部访问（局域网、cpolar等）
    port: 5173,           // 明确指定端口
    allowedHosts: [       // 允许访问的主机列表
      'localhost',
      '.cpolar.top',      // 允许所有 cpolar 子域名
      '.r25.cpolar.top',   // 允许 r25 区域 cpolar 域名
      '65e1d013.r25.cpolar.top'  // 可选：明确指定你的 cpolar 地址
    ],
    proxy: {
      '/api': {
        target: 'http://localhost:9000',
        changeOrigin: true,
        cookieDomainRewrite: 'localhost', // v11.9: 确保 Cookie 在 proxy 转发时不被浏览器丢弃
      },
      // v20.13.0：WebSocket 实时审批通知
      '/ws': {
        target: 'ws://localhost:9000',
        ws: true,
        changeOrigin: true,
      },
    }
  },
  build: {
    target: 'es2015',
  },
})