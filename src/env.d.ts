// Optional bindings: present on the public service, absent when self-hosting.
interface Extra { OWNER_KEY?: string; EMAIL?: SendEmail; TURNSTILE_SITEKEY?: string; TURNSTILE_SECRET?: string }
type AppEnv = Omit<Env, 'BASE_PATH' | 'TRAP_HOST' | 'MAIL_FROM' | 'DELAY_MS' | 'OWNER_KEY'> & Extra & { BASE_PATH: string; TRAP_HOST: string; MAIL_FROM: string; DELAY_MS: string; APP_ORIGIN?: string; OPERATOR?: string; BRAND_LOGO?: string };
// What Cloudflare passes in. index.ts fills the gaps to make an AppEnv.
type Optional = 'BASE_PATH' | 'TRAP_HOST' | 'MAIL_FROM' | 'DELAY_MS';
type Settings = Omit<AppEnv, Optional> & Partial<Pick<AppEnv, Optional>>;
