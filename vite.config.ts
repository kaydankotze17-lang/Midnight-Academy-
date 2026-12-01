import react from '@vitejs/plugin-react';
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type Plugin, type PluginOption } from 'vite';

const require = createRequire(import.meta.url);
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

function collectTailwindCandidates(rootDir: string): string[] {
  const candidates = new Set<string>();
  const scanRoots = [path.join(rootDir, 'src'), path.join(rootDir, 'index.html')];

  const scanFile = (filePath: string) => {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const match of content.matchAll(/[A-Za-z0-9_:/[\].\-!@#%]+/g)) {
      candidates.add(match[0]);
    }
  };

  const walkDir = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'dist') {
          walkDir(fullPath);
        }
      } else if (/\.(tsx?|jsx?|html)$/i.test(entry.name)) {
        scanFile(fullPath);
      }
    }
  };

  for (const target of scanRoots) {
    if (!fs.existsSync(target)) continue;
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      walkDir(target);
    } else if (stat.isFile()) {
      scanFile(target);
    }
  }
  return Array.from(candidates);
}

function tailwindPureJsFallbackPlugin(): Plugin {
  return {
    name: 'tailwind-pure-js-fallback',
    enforce: 'pre',
    async transform(code, id) {
      const cleanId = id.split('?')[0];
      if (!cleanId.endsWith('.css') || !/@import\s+["']tailwindcss["']/.test(code)) {
        return null;
      }
      const { compile } = await import('tailwindcss');
      const twRoot = path.dirname(require.resolve('tailwindcss/package.json'));
      const compiler = await compile(code, {
        base: path.dirname(cleanId),
        loadStylesheet: async (sheetId: string, base: string) => {
          const resolved =
            sheetId === 'tailwindcss'
              ? path.join(twRoot, 'index.css')
              : sheetId.startsWith('tailwindcss/')
                ? path.join(twRoot, sheetId.slice('tailwindcss/'.length))
                : path.resolve(base || twRoot, sheetId);
          return {
            path: resolved,
            base: path.dirname(resolved),
            content: fs.readFileSync(resolved, 'utf8'),
          };
        },
      });
      const css = compiler.build(collectTailwindCandidates(ROOT_DIR));
      return { code: css, map: null };
    },
  };
}

async function resolveTailwindPlugin(): Promise<{ plugin: PluginOption; nativeAvailable: boolean }> {
  if (process.env.FORCE_PURE_JS_TAILWIND === '1') {
    return { plugin: tailwindPureJsFallbackPlugin(), nativeAvailable: false };
  }
  try {
    const mod = await import('@tailwindcss/vite');
    return { plugin: mod.default(), nativeAvailable: true };
  } catch {
    return { plugin: tailwindPureJsFallbackPlugin(), nativeAvailable: false };
  }
}

export default defineConfig(async () => {
  const { plugin: tailwindPlugin, nativeAvailable } = await resolveTailwindPlugin();

  return {
    plugins: [
      react(),
      tailwindPlugin,
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(ROOT_DIR, 'dist');
          const srcAssets = path.resolve(ROOT_DIR, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: nativeAvailable ? undefined : { cssMinify: false },
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

