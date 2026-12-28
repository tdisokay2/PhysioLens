from pathlib import Path
from sqlite3 import Connection

from sqlalchemy import URL, Engine, create_engine, event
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
