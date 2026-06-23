FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Системные зависимости (gcc нужен для некоторых Python-пакетов)
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY ./app ./app
COPY ./alembic ./alembic
COPY ./alembic.ini ./alembic.ini

# entrypoint накатывает миграции перед запуском приложения — это
# делает первый запуск стека работающим из коробки, без ручного
# `make migrate-up` для каждого сервиса. См. сам скрипт.
#
# Sed-стрип \r защищает от Windows CRLF — если репозиторий клонирован
# на Windows без .gitattributes, скрипт может прийти с \r\n, и тогда
# Linux напишет "/usr/bin/env: 'sh\r': No such file or directory".
COPY ./entrypoint.sh /entrypoint.sh
RUN sed -i 's/\r$//' /entrypoint.sh && chmod +x /entrypoint.sh

EXPOSE 8000

ENTRYPOINT ["/entrypoint.sh"]

# В dev: hot-reload включён. CMD передаётся в exec "$@" в entrypoint.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]
