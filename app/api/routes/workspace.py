from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from ...schemas.requests import DrawingReq, NoteReq, SessionSaveReq
from ..dependencies import get_engine, repo, resolve_uid

router = APIRouter(prefix="/api", tags=["workspace"])


@router.post("/sessions/save")
def save_session(req: SessionSaveReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    if not eng.clock:
        raise HTTPException(status_code=400, detail="No active replay session")
    blob = eng.export_session_blob()
    if req.drawings is not None:
        repo.replace_drawings_for_instrument(uid, eng.clock.symbol, req.drawings)
        blob["drawings"] = req.drawings
    else:
        blob["drawings"] = repo.list_drawings(uid, eng.clock.symbol)
    repo.save_session(uid, eng.clock.session_id, req.name, eng.clock.symbol, eng.clock.current_ts, blob)
    return {"status": "saved", "session_id": eng.clock.session_id, "name": req.name}


@router.get("/sessions")
def list_sessions(uid: str = Depends(resolve_uid)):
    return repo.list_sessions(uid)


@router.post("/sessions/{session_id}/restore")
def restore_session(session_id: str, uid: str = Depends(resolve_uid)):
    loaded = repo.load_session(uid, session_id)
    if not loaded:
        raise HTTPException(status_code=404, detail="Session not found")
    blob = loaded["state"]
    state = get_engine(uid).restore_session_blob(blob)
    if "drawings" in blob and blob.get("clock", {}).get("symbol"):
        repo.replace_drawings_for_instrument(uid, blob["clock"]["symbol"], blob["drawings"])
    state["restored_drawings"] = repo.list_drawings(uid, loaded["symbol"])
    return state


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str, uid: str = Depends(resolve_uid)):
    repo.delete_session(uid, session_id)
    return {"status": "deleted"}


@router.get("/drawings")
def list_drawings(instrument: str = Query(...), uid: str = Depends(resolve_uid)):
    return repo.list_drawings(uid, instrument)


@router.post("/drawings")
def save_drawing(req: DrawingReq, uid: str = Depends(resolve_uid)):
    repo.save_drawing(uid, req.id, req.instrument, req.tool_type, req.data)
    return {"status": "saved", "id": req.id}


@router.delete("/drawings/{drawing_id}")
def delete_drawing(drawing_id: str, uid: str = Depends(resolve_uid)):
    repo.delete_drawing(uid, drawing_id)
    return {"status": "deleted"}


@router.post("/notes")
def add_note(req: NoteReq, uid: str = Depends(resolve_uid)):
    return repo.save_note(uid, req.model_dump())


@router.get("/notes")
def get_notes(session_id: Optional[str] = None, uid: str = Depends(resolve_uid)):
    return repo.list_notes(uid, session_id=session_id)
