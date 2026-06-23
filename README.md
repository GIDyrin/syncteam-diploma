# SyncTeam

Микросервисная платформа для синхронизации расписания и управления задачами в малых командах: задачи с настраиваемым workflow, групповой календарь с RSVP и проверкой пересечений, in-app и email-уведомления.

Состоит из двух компонентов в этом репозитории:

- **`syncteam/`** — backend: 4 микросервиса на FastAPI, nginx-gateway, PostgreSQL, RabbitMQ, Redis.
- **`syncteam-web/`** — frontend: Next.js 15 + TypeScript + Tailwind.

## Стек

| Слой | Технологии |
|---|---|
| Gateway | nginx 1.27 (маршрутизация `/api/v1/*`, проксирование SSE) |
| Backend | FastAPI 0.115, SQLAlchemy 2 (async + asyncpg), Alembic |
| БД | PostgreSQL 16 (изолированные инстансы на сервис) |
| Очередь | RabbitMQ 3.13 + aio-pika (topic exchange `syncteam.events`) |
| Кэш / in-app store | Redis 7 |
| Auth | JWT (HS256, python-jose) + bcrypt; refresh-токен в httpOnly cookie |
| Email | aiosmtplib + Jinja2 (режимы dev / mailhog / starttls / ssl) |
| Frontend | Next.js 15.5, React 19, TypeScript strict, Tailwind 3 |
| State | TanStack Query 5 (server-state) + Zustand 5 (client-state) |
| Формы | react-hook-form + zod |
| UI | Radix UI + shadcn/ui-подход, lucide-react |
| Realtime | SSE через `@microsoft/fetch-event-source` |
| Контейнеризация | Docker + Compose, multi-stage builds |

## Микросервисы

| Сервис | Зона ответственности |
|---|---|
| `user_service` | Аутентификация (JWT + refresh), пользователи, группы, приглашения, передача владения, аватары |
| `task_service` | Задачи, workflow (статусы и переходы), теги, комментарии, вложения |
| `calendar_service` | События, RSVP, проверка пересечений (availability), преобразование задач в события |
| `notification_service` | In-app уведомления (Redis), email (SMTP), SSE-стрим |

Между сервисами три канала связи: REST (httpx) для проверки прав и обогащения данных, RabbitMQ для асинхронных событий, SSE для push-уведомлений в браузер.

## Запуск

Требуется Docker и Docker Compose v2.

```bash
git clone <repo-url> syncteam-project
cd syncteam-project/syncteam
cp .env.example .env
docker compose up -d --build
```

Первый запуск занимает 90–120 секунд (сборка образов + миграции). Последующие — 15–20.

После старта:

- Веб-интерфейс: <http://localhost:8080>
- Swagger по сервисам: `/api/v1/users/docs`, `/api/v1/tasks/docs`, `/api/v1/events/docs`, `/api/v1/notifications/docs`
- RabbitMQ Management: <http://localhost:15672> (логин из `.env`)

### Email в режиме разработки

По умолчанию (`SMTP_MODE=dev`) письма пишутся в логи `notification_service`. Чтобы посмотреть их в почтовом клиенте:

```bash
docker compose --profile mail up -d
```

После этого в `.env` переключи `SMTP_MODE=mailhog` и `docker compose restart notification_service`. UI MailHog — <http://localhost:8025>.

Реальный SMTP (Gmail / Yandex / Mailtrap) — см. профили в `.env.example`.

## Команды разработки

В `syncteam/` есть `Makefile` со всеми типовыми командами:

```bash
make up              # поднять основной стек
make down            # остановить
make logs            # логи всех сервисов
make logs-task       # логи одного сервиса
make migrate-up SERVICE=user    # alembic upgrade head
make migrate-revision SERVICE=task MSG="add foo"
make clean           # down -v (внимание: удалит БД)
make help            # полный список
```

## Структура

```
.
├── syncteam/                   # Backend
│   ├── docker-compose.yml      # Оркестрация всех сервисов
│   ├── Makefile                # Команды разработки
│   ├── .env.example            # Шаблон конфигурации
│   ├── gateway/
│   │   └── nginx.conf          # API Gateway + SSE-настройки
│   └── services/
│       ├── user_service/       # auth, users, groups, invitations
│       ├── task_service/       # tasks, workflows, comments, attachments
│       ├── calendar_service/   # events, RSVP, availability
│       └── notification_service/ # SSE, email, RabbitMQ consumer
│
└── syncteam-web/               # Frontend (Next.js)
    ├── app/                    # App Router
    │   ├── (auth)/             # login, register
    │   ├── dashboard/          # Список групп
    │   ├── groups/[id]/        # Tasks / Calendar / Members tabs
    │   ├── invitations/[token]/
    │   └── profile/
    ├── components/
    │   ├── app/                # AppShell, NotificationsBell
    │   ├── auth/
    │   ├── groups/             # WorkflowEditor, TagsEditor
    │   ├── tasks/              # TasksBoard, TaskFormDialog, ...
    │   ├── calendar/           # CalendarPanel, EventFormDialog
    │   └── ui/                 # Button, Dialog, Input, ...
    └── lib/
        ├── api/                # axios-клиенты по сервисам
        ├── stores/             # Zustand (auth, text-scale)
        └── types/              # TypeScript-типы API
```

## Архитектурные заметки

- **Stateless-сервисы.** Всё состояние в БД/Redis, сервисы готовы к горизонтальному масштабированию через `docker compose --scale` или Kubernetes.
- **Автомиграции.** Каждый `entrypoint.sh` ждёт Postgres и накатывает `alembic upgrade head` перед стартом приложения — клонируешь репозиторий и сразу `docker compose up`.
- **Default workflow.** При создании группы `task_service` слушает событие `group.created` из RMQ и создаёт дефолтный набор статусов (К выполнению → В работе → На проверке → Готово) и переходов между ними.
- **Кэширование cross-service запросов.** `task_service` и `calendar_service` кэшируют ответы `GET /groups/{id}` в Redis (TTL 60s + точечная инвалидация по `group.ownership_transferred` / `group.member_added`).
- **Graceful degradation.** Если `notification_service` упал — остальные сервисы работают; события копятся в RMQ-очереди и обработаются после восстановления.

## Автор

Дырин Г.И., курсовой проект по дисциплине «Программная инженерия», ИЭС МГУ им. Н.П. Огарёва, 2026.
