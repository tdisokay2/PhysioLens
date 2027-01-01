from sqlalchemy import Connection, inspect, select
from sqlalchemy.orm import Session

from app.models.rehabilitation import Base, RehabilitationSession
from app.services.session_completion import summarize_session

SCHEMA_VERSION = 2


def initialize_schema(connection: Connection) -> None:
    """Create missing tables and upgrade older files. Existing rows are kept.

    The caller holds the write lock, so two starting processes cannot collide.
    """
    version = connection.exec_driver_sql("PRAGMA user_version").scalar_one()
    if version > SCHEMA_VERSION:
        raise RuntimeError(f"Database schema {version} is newer than this application")
    existing = set(inspect(connection).get_table_names())
    Base.metadata.create_all(connection)
    if version < SCHEMA_VERSION:
        if "rehabilitation_sessions" in existing:
            add_missing_columns(connection)
            if version < 1:
                assess_finished_sessions(connection)
        connection.exec_driver_sql(f"PRAGMA user_version = {SCHEMA_VERSION}")


def add_missing_columns(connection: Connection) -> None:
    """Add the clinical and plan columns, which are all nullable, and their indexes."""
    for name in ("rehabilitation_sessions", "measurements"):
        table = Base.metadata.tables[name]
        present = {column["name"] for column in inspect(connection).get_columns(name)}
        for column in table.columns:
            if column.name not in present:
                kind = column.type.compile(connection.dialect)
                for key in column.foreign_keys:
                    kind += f" REFERENCES {key.column.table.name} ({key.column.name})"
                connection.exec_driver_sql(
                    f'ALTER TABLE {name} ADD COLUMN "{column.name}" {kind}'
                )
        for index in table.indexes:
            index.create(connection, checkfirst=True)


def assess_finished_sessions(connection: Connection) -> None:
    with Session(connection, join_transaction_mode="create_savepoint") as db:
        finished = select(RehabilitationSession).where(
            RehabilitationSession.status == "completed"
        )
        for session in db.scalars(finished):
            summarize_session(db, session)
            # Keep the stored value. Without an assignment onupdate would write now.
            session.updated_at = RehabilitationSession.updated_at
        db.commit()
