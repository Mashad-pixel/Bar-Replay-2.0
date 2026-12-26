"""Batch read for the multi-chart workspace: one request returns every pane's candles and indicators."""
from fastapi import APIRouter, Depends

from ...replay.chart_panes import build_panes
from ...schemas.workspace import ChartPanesReq
from ..dependencies import get_engine, resolve_uid
from .replay import _fast_json

router = APIRouter(prefix="/api/charts", tags=["charts"])


@router.post("/panes")
def get_chart_panes(req: ChartPanesReq, uid: str = Depends(resolve_uid)):
    engine = get_engine(uid)
    panes = [p.model_dump() for p in req.panes]
    return _fast_json(build_panes(engine, panes, limit=req.limit))
