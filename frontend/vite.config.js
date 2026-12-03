import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const srcDir = fileURLToPath(new URL('./src', import.meta.url));

const DEFAULT_API_URL = 'https://schoolapi.lan:4444/api';
const DEFAULT_FREEPBX_HOST = 'freepbx.local';
const DEFAULT_JITSI_DOMAIN = 'server-jitsi.duckdns.org';

const hostOf = (value, fallback) =>
  String(value || '')
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '') || fallback;

// Header bảo mật cho Cloudflare Pages
function securityHeaders(env) {
  const api = new URL(env.VITE_API_URL || DEFAULT_API_URL);
  const apiWs = `${api.protocol === 'https:' ? 'wss:' : 'ws:'}//${api.host}`;
  const freepbx = hostOf(env.VITE_FREEPBX_HOST, DEFAULT_FREEPBX_HOST);
  const jitsi = `https://${hostOf(env.VITE_JITSI_DOMAIN, DEFAULT_JITSI_DOMAIN)}`;
  const jitsiWs = jitsi.replace('https:', 'wss:');
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${jitsi}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${api.origin}`,
    "media-src 'self' blob:",
    `connect-src 'self' ${api.origin} ${apiWs} wss://${freepbx}:8089 ${jitsi} ${jitsiWs}`,
    `frame-src ${jitsi}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  const source = [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  X-Frame-Options: DENY',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    `  Permissions-Policy: camera=(self "${jitsi}"), microphone=(self "${jitsi}"), display-capture=(self "${jitsi}"), geolocation=(), payment=()`,
    '',
  ].join('\n');
  return {
    name: 'security-headers',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), securityHeaders(env)],
    resolve: {
      alias: { '@': srcDir },
    },
  };
});
