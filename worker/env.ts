/// <reference types="@cloudflare/workers-types" />

export interface WorkerEnv {
  DB: D1Database;
  ASSETS?: Fetcher;
  GROQ_API_KEY?: string;
  SESSION_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  RESEND_API_KEY?: string;
  SUPPORT_WHATSAPP_PHONE?: string;
  SUPPORT_EMAIL?: string;
  APP_URL?: string;
}
