from fastapi import APIRouter

from backend.api.routes import (
    admin_users,
    audit,
    auth,
    charts,
    dashboards,
    data_sources,
    datasets,
    health,
    tags,
)

# Все роуты бэкенда под префиксом /api
api_router = APIRouter(prefix="/api")


def setup_router(app):
    api_router.include_router(health.router, tags=["health"])
    api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
    api_router.include_router(
        admin_users.router, prefix="/admin/users", tags=["admin-users"]
    )
    api_router.include_router(
        data_sources.router, prefix="/data-sources", tags=["data-sources"]
    )
    api_router.include_router(datasets.router, prefix="/datasets", tags=["datasets"])
    api_router.include_router(charts.router, prefix="/charts", tags=["charts"])
    api_router.include_router(
        dashboards.router, prefix="/dashboards", tags=["dashboards"]
    )
    api_router.include_router(audit.router, prefix="/audit", tags=["audit"])
    api_router.include_router(tags.router, prefix="/tags", tags=["tags"])

    app.include_router(api_router)
    return app
