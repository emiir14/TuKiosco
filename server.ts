import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { createServer as createViteServer } from 'vite';
import { workerApp } from './worker/index';
import type { WorkerEnv } from './worker/env';
import { createLocalSqliteD1 } from './worker/localSqliteD1';

function loadLocalEnvFile(): void {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!key || process.env[key] !== undefined) continue;
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
};

function serveBuiltStaticFile(distDir: string, reqUrl: string, res: http.ServerResponse): void {
  let pathname: string;
  try {
    pathname = decodeURIComponent(reqUrl.split('?')[0] || '/');
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }

  if (pathname.includes('\0')) {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }

  const resolvedDist = path.resolve(distDir);
  const relativePath = pathname.replace(/^\/+/, '');
  let targetFile = path.resolve(resolvedDist, relativePath || 'index.html');

  if (targetFile !== resolvedDist && !targetFile.startsWith(resolvedDist + path.sep)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
    targetFile = path.resolve(resolvedDist, 'index.html');
  }

  if (!fs.existsSync(targetFile)) {
    res.statusCode = 404;
    res.end('Build not found');
    return;
  }

  const ext = path.extname(targetFile).toLowerCase();
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  fs.createReadStream(targetFile).pipe(res);
}

async function startServer() {
  loadLocalEnvFile();

  const localEnv: WorkerEnv = {
    DB: createLocalSqliteD1(),
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET,
    WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN,
    WHATSAPP_ACCESS_TOKEN: process.env.WHATSAPP_ACCESS_TOKEN,
    WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    SUPPORT_WHATSAPP_PHONE: process.env.SUPPORT_WHATSAPP_PHONE || '5493517887715',
    SUPPORT_EMAIL: process.env.SUPPORT_EMAIL || 'emirderespaldo@gmail.com',
    APP_URL: process.env.APP_URL,
    BILLING_BANK_ALIAS: process.env.BILLING_BANK_ALIAS,
    BILLING_BANK_CBU: process.env.BILLING_BANK_CBU,
    BILLING_BANK_HOLDER: process.env.BILLING_BANK_HOLDER,
    BILLING_BANK_NAME: process.env.BILLING_BANK_NAME,
    BILLING_BANK_CUIT: process.env.BILLING_BANK_CUIT,
    USAGE_ADMIN_USER: process.env.USAGE_ADMIN_USER,
    USAGE_ADMIN_PASSWORD: process.env.USAGE_ADMIN_PASSWORD,
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
    CLOUDFLARE_OAUTH_CLIENT_ID: process.env.CLOUDFLARE_OAUTH_CLIENT_ID,
    CLOUDFLARE_OAUTH_REFRESH_TOKEN: process.env.CLOUDFLARE_OAUTH_REFRESH_TOKEN,
  };

  const honoListener = getRequestListener((request) =>
    workerApp.fetch(request, localEnv)
  );

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');
  const vite = !isProd
    ? await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      })
    : null;

  const server = http.createServer(async (req, res) => {
    const rawUrl = req.url || '/';
    const proto = req.headers['x-forwarded-proto'];
    if (
      isProd &&
      typeof proto === 'string' &&
      proto === 'http' &&
      req.headers.host
    ) {
      res.statusCode = 301;
      res.setHeader('Location', `https://${req.headers.host}${rawUrl}`);
      res.end();
      return;
    }

    const pathname = rawUrl.split('?')[0] || '/';
    const isWorkerRoute =
      pathname.startsWith('/api/') ||
      pathname === '/robots.txt' ||
      pathname === '/sitemap.xml' ||
      pathname === '/llm.txt' ||
      pathname === '/llms.txt';

    if (isWorkerRoute) {
      await honoListener(req, res);
      return;
    }

    if (vite) {
      vite.middlewares(req, res, () => {
        res.statusCode = 404;
        res.end('Not found');
      });
      return;
    }

    serveBuiltStaticFile(distDir, rawUrl, res);
  });

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TuKiosco local Cloudflare-parity server listening on http://localhost:${PORT}`);
  });
}

startServer();
