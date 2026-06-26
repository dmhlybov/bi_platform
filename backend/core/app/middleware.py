# core/app/middleware.py
import json
import logging
import time
from datetime import datetime, timezone

from fastapi import Request
from fastapi.middleware.cors import CORSMiddleware

from backend.core.app.logging import setup_logging, user_email_var

logger = setup_logging(None)
access_logger = logging.getLogger("access")


def _decode_user_id(request: Request) -> str | None:
    """Быстро извлекает user_id из JWT без верификации подписи (только для логов)."""
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return None
    token = auth[7:]
    parts = token.split(".")
    if len(parts) != 3:
        return None
    try:
        import base64

        payload_b64 = parts[1] + "=="  # padding
        payload = json.loads(base64.urlsafe_b64decode(payload_b64))
        return str(payload.get("sub", ""))
    except Exception:
        return None


async def log_requests(request: Request, call_next):
    start = time.monotonic()

    try:
        response = await call_next(request)
    except Exception:
        logger.exception("Unhandled error during request processing")
        raise

    email = getattr(request.state, "user_email", None)
    if email:
        user_email_var.set(email)

    user_id = getattr(request.state, "user_id", None) or _decode_user_id(request)

    duration_ms = round((time.monotonic() - start) * 1000, 1)

    record = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "method": request.method,
        "path": request.url.path,
        "status_code": response.status_code,
        "duration_ms": duration_ms,
        "user_id": user_id,
    }
    access_logger.info(json.dumps(record, ensure_ascii=False))

    return response


def setup_middleware(app):
    app.middleware("http")(log_requests)

    origins = [
        "https://devtest.smmwall.org",
        "http://localhost:8081",
    ]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
