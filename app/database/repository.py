from .connection import init_db
from .repositories.user_repo import UserRepository
from .repositories.session_repo import SessionRepository
from .repositories.workspace_repo import WorkspaceRepository


class Repository(UserRepository, SessionRepository, WorkspaceRepository):
    """Unified facade composing User, Session, and Workspace repositories."""

    def __init__(self):
        init_db()
