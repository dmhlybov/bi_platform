from fastapi import Depends, FastAPI
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from backend.core.app.deps import bind_user_context
from backend.core.app.middleware import setup_middleware
from backend.core.app.exceptions import setup_exception_handlers
from backend.core.app.logging import setup_logging
from backend.core.app.router import setup_router
from backend.core.app.startup import startup_event, shutdown_event
from backend.core.limiter import limiter


def create_app() -> FastAPI:
    # Инициализируем логирование один раз (idempotent, как в обновлённом setup_logging)
    setup_logging()

    # Кладём bind_user_context в dependencies — он выполнится на КАЖДЫЙ HTTP-запрос
    app = FastAPI(dependencies=[Depends(bind_user_context)])

    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

    setup_middleware(app)
    setup_exception_handlers(app)
    # setup_websocket_routes(app)
    setup_router(app)

    async def _startup():
        await startup_event(app)

    async def _shutdown():
        await shutdown_event(app)

    app.on_event("startup")(_startup)
    app.on_event("shutdown")(_shutdown)

    return app
