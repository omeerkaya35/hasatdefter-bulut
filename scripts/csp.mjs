import crypto from 'node:crypto';

const SUPABASE = 'bvtkjagpblurhkzqyevj.supabase.co';

/** Satır içi betikler yalnızca SHA-256 özetleriyle çalışır; dış kaynaklı betiğe izin yoktur. */
export function contentSecurityPolicy(html) {
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(match => `'sha256-${crypto.createHash('sha256').update(match[1], 'utf8').digest('base64')}'`);
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    `connect-src 'self' https://${SUPABASE} wss://${SUPABASE}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}
