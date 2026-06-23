"""Отправка email через aiosmtplib + Jinja2 шаблоны.

Поддерживаются 4 режима через `SMTP_MODE`:

В dev-режиме письма НЕ отправляются — содержимое летит в логи.
Это позволяет проверить цепочку «событие → email» без настройки SMTP.

В режиме `mailhog` (нет TLS, нет auth) письма уходят на mailhog:1025
и отображаются в Web UI на :8025 — то же самое поведение, что у настоящего
SMTP, но в безопасной песочнице.

В режимах `starttls`/`ssl` письма уходят на реальный SMTP-сервер (Gmail и т.д.)
с авторизацией. Для Gmail/Yandex/Mail.ru НУЖЕН **App Password**, не обычный
пароль от почты — см. инструкцию в README.
"""
import logging
from email.message import EmailMessage
from pathlib import Path

import aiosmtplib
from jinja2 import Environment, FileSystemLoader, select_autoescape

from app.config import settings


log = logging.getLogger(__name__)

_TEMPLATES_DIR = Path(__file__).parent / "templates"

_jinja = Environment(
    loader=FileSystemLoader(_TEMPLATES_DIR),
    autoescape=select_autoescape(["html"]),
    enable_async=False,
)


def render_template(name: str, **context) -> str:
    """Рендерит шаблон по имени файла относительно email_sender/templates/."""
    template = _jinja.get_template(name)
    return template.render(**context)


async def send_email(
    *,
    to: str,
    subject: str,
    body_text: str,
    body_html: str | None = None,
) -> bool:
    """Отправить email. Возвращает True если успешно (или dev-логика).

    Никогда не бросает — все ошибки SMTP логируются и возвращается False.
    """
    mode = settings.SMTP_MODE.lower()

    if mode == "dev":
        log.info(
            "[email/dev] To: %s | Subject: %s\n--- BODY ---\n%s\n--- END ---",
            to, subject, body_text,
        )
        return True

    msg = EmailMessage()
    msg["From"] = settings.SMTP_FROM
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body_text)
    if body_html:
        msg.add_alternative(body_html, subtype="html")

    # Параметры подключения зависят от mode
    common = dict(
        hostname=settings.SMTP_HOST,
        port=settings.SMTP_PORT,
        timeout=settings.SMTP_TIMEOUT_S,
    )

    try:
        if mode == "mailhog":
            # MailHog не требует ни TLS, ни auth
            await aiosmtplib.send(msg, **common, start_tls=False, use_tls=False)
        elif mode == "starttls":
            # Gmail/Yandex/Mailtrap (typical port 587 / 2525)
            await aiosmtplib.send(
                msg, **common,
                start_tls=True,
                username=settings.SMTP_USER or None,
                password=settings.SMTP_PASSWORD or None,
            )
        elif mode == "ssl":
            # SSL on connect (typical port 465)
            await aiosmtplib.send(
                msg, **common,
                use_tls=True,
                username=settings.SMTP_USER or None,
                password=settings.SMTP_PASSWORD or None,
            )
        else:
            log.warning(
                "[email] unknown SMTP_MODE=%s — supported: dev, mailhog, starttls, ssl",
                mode,
            )
            return False

        log.info("[email/%s] sent to %s: %s", mode, to, subject)
        return True
    except Exception as exc:  # noqa: BLE001
        log.warning("[email/%s] failed to send to %s: %s", mode, to, exc)
        return False
