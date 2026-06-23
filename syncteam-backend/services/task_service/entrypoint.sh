#!/bin/sh
# entrypoint.sh — общий стартовый скрипт для user_service / task_service /
# calendar_service. Делает три вещи:
#
# 1. Ждёт пока БД станет доступна (даже c healthcheck'ом в compose
#    бывает «гонка» — postgres готов отвечать на pg_isready, но ещё не
#    принимает реальные подключения). Простая retry-петля решает.
#
# 2. Накатывает alembic миграции до head. Идемпотентно: если БД уже
#    на head — alembic просто скажет «nothing to do» и выйдет нулём.
#    Это значит что каждый последующий запуск стека (включая первый
#    запуск у нового разработчика) автоматически создаёт схему.
#
# 3. Запускает uvicorn с переданными аргументами. Через `exec` чтобы
#    PID 1 был uvicorn'ом — иначе SIGTERM от docker stop не дойдёт
#    до приложения и контейнер будет прибиваться по таймауту.

set -e

# Парсим DATABASE_URL чтобы взять host:port для wait-петли. URL имеет
# вид postgresql+asyncpg://user:pass@host:port/db — нам нужен фрагмент
# между @ и /. Sed надёжнее, чем грепать через bash-строки.
DB_HOST_PORT=$(echo "$DATABASE_URL" | sed -E 's|^[^@]+@([^/]+)/.*$|\1|')
DB_HOST=$(echo "$DB_HOST_PORT" | cut -d: -f1)
DB_PORT=$(echo "$DB_HOST_PORT" | cut -d: -f2)

# Если порт не указан — postgres дефолт
[ -z "$DB_PORT" ] && DB_PORT=5432

echo "[entrypoint] Waiting for database at $DB_HOST:$DB_PORT..."
ATTEMPTS=0
MAX_ATTEMPTS=30
until python -c "import socket; s=socket.socket(); s.settimeout(2); s.connect(('$DB_HOST', $DB_PORT))" 2>/dev/null; do
  ATTEMPTS=$((ATTEMPTS + 1))
  if [ $ATTEMPTS -ge $MAX_ATTEMPTS ]; then
    echo "[entrypoint] FAILED: database not reachable after $MAX_ATTEMPTS attempts"
    exit 1
  fi
  sleep 1
done
echo "[entrypoint] Database reachable."

echo "[entrypoint] Running alembic upgrade head..."
alembic upgrade head
echo "[entrypoint] Migrations applied."

echo "[entrypoint] Starting application: $@"
exec "$@"
