from .connection import init_db
from .repositories.user_repo import UserRepository
from .repositories.session_repo import SessionRepository
from .repositories.workspace_repo import WorkspaceRepository
from .repositories.state_repo import StateRepository


class Repository(UserRepository, SessionRepository, WorkspaceRepository, StateRepository):
    """Unified facade composing User, Session, Workspace, and autosaved State repositories."""

    def __init__(self):
        init_db()
