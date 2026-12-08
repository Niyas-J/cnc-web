"""DXF geometry extractor using ezdxf."""
from __future__ import annotations

import io
import math
import uuid
from typing import List, Tuple

import ezdxf

from ..models import LayerRole, OutlinePolygon, PadFeature, Point2D, TraceSegment

# DXF $INSUNITS mapping to mm
INSUNITS_TO_MM = {
    0: 1.0,    # Unitless -> assume mm, warn user
    1: 25.4,   # Inches
    2: 304.8,  # Feet
    4: 1.0,    # Millimeters
    5: 10.0,   # Centimeters
    6: 1000.0, # Meters
}


def parse_dxf(
    dxf_bytes: bytes,
    layer_id: str,
    role: LayerRole = "vector_art",
) -> Tuple[List[TraceSegment], List[PadFeature], List[OutlinePolygon], List[str]]:
    """Parse DXF LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC, and SPLINE entities into mm."""
    warnings: List[str] = []
    traces: List[TraceSegment] = []
    pads: List[PadFeature] = []
    outlines: List[OutlinePolygon] = []

    text = dxf_bytes.decode("utf-8", errors="ignore")
    doc = ezdxf.read(io.StringIO(text))
    insunits = int(doc.header.get("$INSUNITS", 0))
    scale = INSUNITS_TO_MM.get(insunits, 1.0)
    if insunits == 0:
        warnings.append("DXF $INSUNITS is unitless (0); assumed millimeters. Verify dimensions in PCB Editor.")

    msp = doc.modelspace()

    def pt(x: float, y: float) -> Point2D:
        return Point2D(x=round(x * scale, 4), y=round(y * scale, 4))

    for entity in msp:
        etype = entity.dxftype()
        e_layer = (entity.dxf.layer or "").lower()
        is_outline = role == "board_outline" or any(k in e_layer for k in ("outline", "edge", "cut", "border"))

        if etype == "LINE":
            pts = [pt(entity.dxf.start.x, entity.dxf.start.y), pt(entity.dxf.end.x, entity.dxf.end.y)]
            if is_outline:
                outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=False))
            else:
                traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=0.25))

        elif etype == "LWPOLYLINE":
            raw_pts = list(entity.get_points("xy"))
            pts = [pt(p[0], p[1]) for p in raw_pts]
            if entity.closed and pts:
                pts.append(pts[0])
            if len(pts) >= 2:
                if is_outline:
                    outlines.append(
                        OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=entity.closed)
                    )
                else:
                    traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=0.25))

        elif etype == "POLYLINE":
            pts = [pt(v.dxf.location.x, v.dxf.location.y) for v in entity.vertices]
            if entity.is_closed and pts:
                pts.append(pts[0])
            if len(pts) >= 2:
                if is_outline:
                    outlines.append(
                        OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=entity.is_closed)
                    )
                else:
                    traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=0.25))

        elif etype == "CIRCLE":
            cx, cy = entity.dxf.center.x, entity.dxf.center.y
            r = entity.dxf.radius
            diam = round(2.0 * r * scale, 3)
            if diam <= 8.0 and not is_outline:
                c = pt(cx, cy)
                pads.append(
                    PadFeature(
                        id=str(uuid.uuid4()),
                        layer_id=layer_id,
                        x=c.x,
                        y=c.y,
                        shape="circle",
                        width=diam,
                        height=diam,
                    )
                )
            else:
                pts = [
                    pt(cx + r * math.cos(2 * math.pi * k / 36), cy + r * math.sin(2 * math.pi * k / 36))
                    for k in range(37)
                ]
                if is_outline:
                    outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=True))
                else:
                    traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=0.25))

        elif etype == "ARC":
            cx, cy = entity.dxf.center.x, entity.dxf.center.y
            r = entity.dxf.radius
            a0 = math.radians(entity.dxf.start_angle)
            a1 = math.radians(entity.dxf.end_angle)
            if a1 <= a0:
                a1 += 2 * math.pi
            steps = 20
            pts = [pt(cx + r * math.cos(a0 + (a1 - a0) * k / steps), cy + r * math.sin(a0 + (a1 - a0) * k / steps)) for k in range(steps + 1)]
            if is_outline:
                outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=False))
            else:
                traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=0.25))

        elif etype == "SPLINE":
            try:
                pts = [pt(p[0], p[1]) for p in entity.flattening(0.1)]
                if len(pts) >= 2:
                    traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=0.25))
            except Exception:
                pass

    return traces, pads, outlines, warnings
