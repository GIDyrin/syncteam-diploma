import { NextResponse, type NextRequest } from 'next/server';

/**
 * Host enforcement middleware.
 *
 * Фронт настроен работать через gateway (единый origin с API).
 * Управление через env:
 *   ALLOWED_HOSTS=localhost:8080  → жёсткий whitelist
 *   ALLOWED_HOSTS=*               → выключить
 *   переменная не задана          → выключить (по умолчанию ничего не ломаем)
 */


const RAW = process.env.ALLOWED_HOSTS ?? '';
const ALLOWED_HOSTS = RAW
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

const ENABLED =
  ALLOWED_HOSTS.length > 0 && !ALLOWED_HOSTS.includes('*');

// Hostnames без портов из whitelist'а — для loose-matching за reverse-proxy
const ALLOWED_HOSTNAMES_NO_PORT = new Set(
  ALLOWED_HOSTS.map((h) => h.split(':')[0]),
);

function isAllowed(host: string): boolean {
  if (ALLOWED_HOSTS.includes(host)) return true;
  // Loose: nginx с `proxy_set_header Host $host` нормализует и обрезает порт
  if (!host.includes(':') && ALLOWED_HOSTNAMES_NO_PORT.has(host)) return true;
  return false;
}

function getRequestHost(request: NextRequest): string {
  // Если когда-нибудь добавишь в gateway `proxy_set_header X-Forwarded-Host
  // $http_host;` — будем брать оригинальный host клиента отсюда. Сейчас
  // gateway этот header не шлёт, fallback'аемся на Host (нормализованный nginx'ом).
  const xfh = request.headers.get('x-forwarded-host');
  if (xfh) return xfh.toLowerCase().split(',')[0].trim();
  return (request.headers.get('host') ?? '').toLowerCase();
}

export function middleware(request: NextRequest) {
  if (!ENABLED) return NextResponse.next();

  const host = getRequestHost(request);
  if (isAllowed(host)) return NextResponse.next();

  // GET/HEAD — мягко редиректим на первый host из whitelist'а
  if (request.method === 'GET' || request.method === 'HEAD') {
    const target = ALLOWED_HOSTS[0];
    const [tHost, tPort] = target.split(':');
    const url = request.nextUrl.clone();
    url.host = tHost;
    url.port = tPort ?? '';
    return NextResponse.redirect(url, 307);
  }

  return new NextResponse(
    JSON.stringify({
      error: 'Forbidden host',
      detail:
        `Frontend must be accessed via gateway. Allowed: ${ALLOWED_HOSTS.join(', ')}`,
      currentHost: host,
    }),
    {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|_next/webpack-hmr|favicon.ico|.*\\.).*)',
  ],
};
