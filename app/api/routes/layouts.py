"""Saved workspace layouts and the autosaved 'last' / 'previous' snapshots. Every call is scoped to the signed-in user."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from ...database.repositories.layout_repo import SNAPSHOT_KINDS
from ...schemas.workspace import LayoutCreateReq, LayoutUpdateReq, SnapshotSaveReq
from ..dependencies import repo, resolve_uid

router = APIRouter(prefix="/api/workspaces", tags=["workspaces"])


def _clean_name(name: Optional[str]) -> str:
    cleaned = " ".join((name or "").split())
    if not cleaned:
        raise HTTPException(status_code=422, detail="Layout name cannot be empty.")
    return cleaned[:80]


def _check_kind(kind: str) -> str:
    if kind not in SNAPSHOT_KINDS:
        raise HTTPException(status_code=404, detail="Unknown workspace snapshot")
    return kind


@router.get("/layouts")
def list_layouts(uid: str = Depends(resolve_uid)):
    return repo.list_layouts(uid)


@router.get("/layouts/default")
def get_default_layout(uid: str = Depends(resolve_uid)):
    return repo.get_default_layout(uid)


@router.post("/layouts")
def create_layout(req: LayoutCreateReq, uid: str = Depends(resolve_uid)):
    try:
        return repo.create_layout(uid, _clean_name(req.name), req.workspace.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@router.get("/layouts/{layout_id}")
def get_layout(layout_id: str, uid: str = Depends(resolve_uid)):
    layout = repo.get_layout(uid, layout_id)
    if layout is None:
        raise HTTPException(status_code=404, detail="Layout not found")
    return layout


@router.put("/layouts/{layout_id}")
def update_layout(layout_id: str, req: LayoutUpdateReq, uid: str = Depends(resolve_uid)):
    name = _clean_name(req.name) if req.name is not None else None
    workspace = req.workspace.model_dump() if req.workspace is not None else None
    layout = repo.update_layout(uid, layout_id, name=name, workspace=workspace, is_default=req.is_default)
    if layout is None:
        raise HTTPException(status_code=404, detail="Layout not found")
    return layout


@router.delete("/layouts/{layout_id}")
def delete_layout(layout_id: str, uid: str = Depends(resolve_uid)):
    if not repo.delete_layout(uid, layout_id):
        raise HTTPException(status_code=404, detail="Layout not found")
    return {"status": "deleted"}


@router.get("/snapshots/{kind}")
def get_snapshot(kind: str, uid: str = Depends(resolve_uid)):
    _check_kind(kind)
    return {"kind": kind, "workspace": repo.load_snapshot(uid, kind)}


@router.put("/snapshots/{kind}")
def save_snapshot(kind: str, req: SnapshotSaveReq, uid: str = Depends(resolve_uid)):
    _check_kind(kind)
    repo.save_snapshot(uid, kind, req.workspace.model_dump())
    return {"status": "saved", "kind": kind}
