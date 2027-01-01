from sqlalchemy import Connection, inspect, select
from sqlalchemy.orm import Session

from app.models.rehabilitation import Base, RehabilitationSession
from app.services.session_completion import summarize_session

SCHEMA_VERSION = 1


def initialize_schema(connection: Connection) -> None:
    """Create missing tables and upgrade older files. Existing rows are kept.

    The caller holds the write lock, so two starting processes cannot collide.
    """
    version = connection.exec_driver_sql("PRAGMA user_version").scalar_one()
    if version > SCHEMA_VERSION:
        raise RuntimeError(f"Database schema {version} is newer than this application")
    existing = set(inspect(connection).get_table_names())
    Base.metadata.create_all(connection)
    if version < 1:
        if "rehabilitation_sessions" in existing:
            upgrade_to_1(connection)
        connection.exec_driver_sql("PRAGMA user_version = 1")


def upgrade_to_1(connection: Connection) -> None:
    """Add the clinical columns, which are all nullable, and assess finished sessions."""
    for name in ("rehabilitation_sessions", "measurements"):
        table = Base.metadata.tables[name]
        present = {column["name"] for column in inspect(connection).get_columns(name)}
        for column in table.columns:
            if column.name not in present:
                kind = column.type.compile(connection.dialect)
                connection.exec_driver_sql(
                    f'ALTER TABLE {name} ADD COLUMN "{column.name}" {kind}'
                )
    with Session(connection, join_transaction_mode="create_savepoint") as db:
        finished = select(RehabilitationSession).where(
            RehabilitationSession.status == "completed"
        )
        for session in db.scalars(finished):
            summarize_session(db, session)
            # Keep the stored value. Without an assignment onupdate would write now.
            session.updated_at = RehabilitationSession.updated_at
        db.commit()
