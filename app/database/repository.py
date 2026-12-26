from .connection import init_db
from .repositories.user_repo import UserRepository
from .repositories.session_repo import SessionRepository
from .repositories.workspace_repo import WorkspaceRepository
from .repositories.state_repo import StateRepository
from .repositories.alert_repo import AlertRepository
from .repositories.indicator_repo import CustomIndicatorRepository
from .repositories.layout_repo import LayoutRepository


class Repository(UserRepository, SessionRepository, WorkspaceRepository, StateRepository,
                 AlertRepository, CustomIndicatorRepository, LayoutRepository):
    """Unified facade composing User, Session, Workspace, autosaved State, price alert, custom indicator
    and workspace layout repositories."""

    def __init__(self):
        init_db()
