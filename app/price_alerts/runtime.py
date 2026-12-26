"""Hook used by the replay step and live poll routes. Evaluates alerts for the user's current session.

Runs only when the caller already advanced the replay or live session, so it adds no background work.
Never raises: a failure here must not break the chart update that triggered it.
"""
import logging
from typing import Any, Dict, List

log = logging.getLogger("replaydesk.alerts")


def evaluate_for_user(service, uid: str, engine) -> List[Dict[str, Any]]:
    if engine.clock is None:
        return []
    try:
        return service.evaluate(uid, engine.visible_candles)
    except Exception:
        log.exception("Alert evaluation failed for %s", uid)
        return []
