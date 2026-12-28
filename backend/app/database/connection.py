from collections.abc import Iterator
from pathlib import Path
from sqlite3 import Connection
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import URL, Engine, create_engine, event
from sqlalchemy.orm import Session
from sqlalchemy.pool import ConnectionPoolEntry

from app.core.config import BACKEND_DIR


def enable_foreign_keys(
    connection: Connection, _connection_record: ConnectionPoolEntry
) -> None:
    cursor = connection.cursor()
    try:
        cursor.execute("PRAGMA foreign_keys = ON")
    finally:
        cursor.close()


def create_sqlite_engine(database_path: Path) -> Engine:
    database_path = BACKEND_DIR / database_path
    database_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(URL.create("sqlite+pysqlite", database=str(database_path)))
    event.listen(engine, "connect", enable_foreign_keys)
    return engine


def get_db(request: Request) -> Iterator[Session]:
    with Session(request.app.state.engine) as session:
        yield session


Database = Annotated[Session, Depends(get_db)]
