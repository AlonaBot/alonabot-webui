// 构建官方 WebUI 的静态资源；开发服务器把 Admin API 与插件路由转发到本机 Core。
import { defineConfig, loadEnv, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // Core 按 base_url 校验 Host 与 Origin，转发时都改写为 Core 自己的来源；Cookie 仍按开发页同源保存。
  const core = loadEnv(mode, '.', 'ALONABOT_').ALONABOT_CORE_URL || 'http://127.0.0.1:7650';
  const forward: ProxyOptions = { target: core, changeOrigin: true, headers: { origin: core } };
  return {
  plugins: [react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
  server: { proxy: { '/api': forward, '/plugins': forward, '/plugin-pages': forward } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-motion', test: /node_modules\/(motion|framer-motion)/, priority: 2 },
            { name: 'vendor-radix', test: /node_modules\/@radix-ui/, priority: 1 },
            {
              name: 'shell', test: /src\/main\.tsx$/, priority: 1,
            },
            // 每种语言的文案合成一个文件，启动时只请求一次。
            { name: id => /\/src\/i18n\/([^/]+)\/[^/]+\.json$/.exec(id)?.[1], test: /\/src\/i18n\/.+\.json$/, priority: 1 },
            {
              name: 'shared',
              minShareCount: 2,
            },
          ],
        },
      },
    },
  },
  };
});
