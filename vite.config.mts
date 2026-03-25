import path from 'path';
import { vendureDashboardPlugin } from '@vendure/dashboard/vite';
import { pathToFileURL } from 'url';
import { defineConfig } from 'vite';

export default defineConfig({
    base: '/dashboard/',
    build: {
        outDir: path.join(__dirname, 'dist/dashboard'),
    },
    plugins: [
        vendureDashboardPlugin({
            // This loads vendure-config.ts at build time — and if vendure-config.ts
            // imports a plugin with heavy AI SDK deps, it causes OOM.
            vendureConfigPath: pathToFileURL('./src/vendure-config.ts'),
            api: {
                host: 'http://localhost',
                port: 3000,
            },
        }),
    ],
});
