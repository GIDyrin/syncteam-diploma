/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // В dev фронт ходит на gateway через переменную NEXT_PUBLIC_API_BASE.
  // На проде nginx сам маршрутизирует /api/v1/* — переписывать не нужно.
  // Оставляем плоско: ходим напрямую через gateway (он же отдаёт фронт).
  experimental: {
    // Отключаем устаревшие webpack-кэши, чтобы dev был стабилен с volume mount
    optimizePackageImports: ['lucide-react'],
  },
  // Standalone build для Docker (если когда-то Dockerfile поднимем)
  output: 'standalone',
};

export default nextConfig;
