/// <reference types="@cloudflare/workers-types" />

export interface WorkerEnv {
  DB: D1Database;
  ASSETS?: Fetcher;
  PASSWORD_HASHER?: DurableObjectNamespace;
  GROQ_API_KEY?: string;
  SESSION_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  RESEND_API_KEY?: string;
  SUPPORT_WHATSAPP_PHONE?: string;
  SUPPORT_EMAIL?: string;
  APP_URL?: string;
  // Private /consumos admin panel.
  USAGE_ADMIN_USER?: string;
  USAGE_ADMIN_PASSWORD?: string;
  // Cloudflare usage analytics. The API token wins; otherwise the panel
  // bootstraps from the OAuth refresh token and rotates it into D1.
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_OAUTH_CLIENT_ID?: string;
  CLOUDFLARE_OAUTH_REFRESH_TOKEN?: string;
}
