const production = process.env.NODE_ENV === 'production';
const password = process.env.ADMIN_PASSWORD ?? (production ? '' : 'local-dev-password');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL 未配置');
if (!password || (production && password.length < 12)) {
  throw new Error('生产环境必须配置至少 12 位的 ADMIN_PASSWORD');
}

const parseBoolean = (value: string | undefined, fallback: boolean) => {
  if (value === undefined) return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error('COOKIE_SECURE 只能是 true 或 false');
};

export const config = {
  production,
  port: Number(process.env.PORT ?? 3000),
  adminUsername: process.env.ADMIN_USERNAME ?? 'admin',
  adminPassword: password,
  bodyLimit: Number(process.env.BODY_LIMIT ?? 5 * 1024 * 1024),
  cookieSecure: parseBoolean(process.env.COOKIE_SECURE, production),
};
