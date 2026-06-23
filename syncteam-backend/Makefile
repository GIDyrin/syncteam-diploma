.PHONY: help up up-mail down build build-web logs ps restart restart-notif restart-web clean shell-user shell-task shell-calendar shell-notif shell-web logs-user logs-task logs-calendar logs-notif logs-web logs-rmq mailhog mailhog-down mailhog-ui

help:
	@echo "SyncTeam — команды разработки:"
	@echo "  make up             — поднять основной стек (без MailHog)"
	@echo "  make up-mail        — поднять стек ВМЕСТЕ с MailHog"
	@echo "  make mailhog        — поднять только MailHog отдельно"
	@echo "  make mailhog-ui     — открыть MailHog Web UI в браузере"
	@echo "  make mailhog-down   — погасить MailHog"
	@echo "  make down           — остановить и удалить все контейнеры"
	@echo "  make build          — пересобрать образы (включая web)"
	@echo "  make build-web      — пересобрать только фронтенд"
	@echo "  make logs           — логи всех сервисов (follow)"
	@echo "  make logs-web       — логи фронтенда"
	@echo "  make logs-notif     — логи notification_service (видны email/уведомления)"
	@echo "  make logs-user      — логи user_service"
	@echo "  make logs-task      — логи task_service"
	@echo "  make logs-calendar  — логи calendar_service"
	@echo "  make logs-rmq       — логи RabbitMQ"
	@echo "  make ps             — статус контейнеров"
	@echo "  make restart        — перезапустить все сервисы"
	@echo "  make restart-web    — перезапустить только фронтенд"
	@echo "  make restart-notif  — перезапустить только notification_service"
	@echo "                        (после изменения SMTP_MODE в .env)"
	@echo "  make clean          — down + удаление volumes (ВНИМАНИЕ: удалит БД)"
	@echo "  make shell-user     — bash в контейнер user_service"
	@echo "  make shell-task     — bash в контейнер task_service"
	@echo "  make shell-calendar — bash в контейнер calendar_service"
	@echo "  make shell-notif    — bash в контейнер notification_service"
	@echo "  make shell-web      — sh в контейнер фронтенда"

up:
	docker compose up -d

up-mail:
	docker compose --profile mail up -d

down:
	docker compose --profile mail down

build:
	docker compose build

logs:
	docker compose logs -f

ps:
	docker compose --profile mail ps

restart:
	docker compose restart

restart-notif:
	docker compose restart notification_service

restart-web:
	docker compose restart web

build-web:
	docker compose build web

logs-web:
	docker compose logs -f web

shell-web:
	docker compose exec web sh

clean:
	docker compose --profile mail down -v

mailhog:
	docker compose --profile mail up -d mailhog

mailhog-down:
	docker compose stop mailhog && docker compose rm -f mailhog

mailhog-ui:
	@echo "Opening http://localhost:$${MAILHOG_UI_PORT:-8025}"
	@command -v xdg-open >/dev/null && xdg-open http://localhost:$${MAILHOG_UI_PORT:-8025} || \
	 command -v open     >/dev/null && open     http://localhost:$${MAILHOG_UI_PORT:-8025} || \
	 echo "Open manually: http://localhost:$${MAILHOG_UI_PORT:-8025}"

shell-user:
	docker compose exec user_service bash

shell-task:
	docker compose exec task_service bash

shell-calendar:
	docker compose exec calendar_service bash

shell-notif:
	docker compose exec notification_service bash

logs-user:
	docker compose logs -f user_service

logs-task:
	docker compose logs -f task_service

logs-calendar:
	docker compose logs -f calendar_service

logs-notif:
	docker compose logs -f notification_service

logs-rmq:
	docker compose logs -f rabbitmq

# ============== Alembic миграции ==============
# Использование:
#   make migrate-revision SERVICE=user MSG="add foo to users"
#   make migrate-up SERVICE=user
#   make migrate-down SERVICE=user
#   make migrate-history SERVICE=user
#   make migrate-stamp SERVICE=user           # пометить БД как «соответствующую head»

SERVICE_DIR = services/$(SERVICE)_service

.PHONY: migrate-revision migrate-up migrate-down migrate-history migrate-stamp

migrate-revision:
	@if [ -z "$(SERVICE)" ] || [ -z "$(MSG)" ]; then \
		echo "Usage: make migrate-revision SERVICE=user|task|calendar MSG=\"...\""; exit 1; \
	fi
	docker compose exec $(SERVICE)_service alembic revision --autogenerate -m "$(MSG)"
	@echo "✅ Миграция создана. Проверь её перед коммитом: $(SERVICE_DIR)/alembic/versions/"

migrate-up:
	@if [ -z "$(SERVICE)" ]; then echo "Usage: make migrate-up SERVICE=user|task|calendar"; exit 1; fi
	docker compose exec $(SERVICE)_service alembic upgrade head

migrate-down:
	@if [ -z "$(SERVICE)" ]; then echo "Usage: make migrate-down SERVICE=user|task|calendar"; exit 1; fi
	docker compose exec $(SERVICE)_service alembic downgrade -1

migrate-history:
	@if [ -z "$(SERVICE)" ]; then echo "Usage: make migrate-history SERVICE=user|task|calendar"; exit 1; fi
	docker compose exec $(SERVICE)_service alembic history --verbose

migrate-stamp:
	@if [ -z "$(SERVICE)" ]; then echo "Usage: make migrate-stamp SERVICE=user|task|calendar"; exit 1; fi
	docker compose exec $(SERVICE)_service alembic stamp head
