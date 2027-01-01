import logging
import secrets
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import Literal
from urllib.parse import unquote

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import Settings
from app.database.connection import create_sqlite_engine
from app.database.schema import initialize_schema
from app.routers import catalog, dashboard, home, plans, sessions


class HideHomeLinkFromAccessLog(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) == 5 and isinstance(args[2], str):
            path = unquote(args[2].partition("?")[0])
            return not (path == "/api/v1/home" or path.startswith("/api/v1/home/"))
        return True


logging.getLogger("uvicorn.access").addFilter(HideHomeLinkFromAccessLog())


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    engine = create_sqlite_engine(Settings().sqlite_path)
    try:
        with engine.begin() as connection:
            connection.exec_driver_sql("BEGIN IMMEDIATE")
            initialize_schema(connection)
        app.state.engine = engine
        app.state.api_key = Settings().api_key
        yield
    finally:
        engine.dispose()


app = FastAPI(title="PhysioLens API", version="0.1.0", lifespan=lifespan)


@app.middleware("http")
async def require_api_key(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    if request.url.path == "/health":
        return await call_next(request)

    expected = request.app.state.api_key
    if expected is not None:
        given = request.headers.get("x-physiolens-key", "")
        if not secrets.compare_digest(
            given.encode(), expected.get_secret_value().encode()
        ):
            return JSONResponse(
                status_code=401,
                content={"detail": "Unauthorized"},
                headers={"Cache-Control": "private, no-store"},
            )
    response = await call_next(request)
    response.headers["Cache-Control"] = "private, no-store"
    if request.url.path.startswith("/api/v1/home"):
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Robots-Tag"] = "noindex"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=Settings().cors_origins,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "X-PhysioLens-Key"],
)
app.include_router(catalog.router, prefix="/api/v1")
app.include_router(sessions.router, prefix="/api/v1")
app.include_router(dashboard.router, prefix="/api/v1")
app.include_router(plans.router, prefix="/api/v1")
app.include_router(home.router, prefix="/api/v1")


@app.exception_handler(RequestValidationError)
async def validation_error(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    # The rejected input may contain a number that cannot be serialized as JSON.
    detail = [
        {"loc": error["loc"], "msg": error["msg"], "type": error["type"]}
        for error in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": detail})


@app.get("/health", tags=["health"])
def health() -> dict[str, Literal["ok"]]:
    return {"status": "ok"}
