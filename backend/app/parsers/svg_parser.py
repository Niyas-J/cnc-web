"""SVG vector path and primitive extractor using svgpathtools + XML ElementTree."""
from __future__ import annotations

import math
import re
import uuid
import xml.etree.ElementTree as ET
from typing import List, Tuple

try:
    from svgpathtools import parse_path
    HAS_SVGPATHTools = True
except ImportError:
    parse_path = None  # type: ignore
    HAS_SVGPATHTools = False

from ..models import LayerRole, OutlinePolygon, PadFeature, Point2D, TraceSegment


def _parse_length_mm(val: str | None) -> float | None:
    if not val:
        return None
    m = re.match(r"^\s*([+-]?[\d.]+)\s*([a-z%]*)\s*$", val.lower())
    if not m:
        return None
    num = float(m.group(1))
    unit = m.group(2)
    factors = {
        "mm": 1.0,
        "cm": 10.0,
        "in": 25.4,
        "pt": 25.4 / 72.0,
        "pc": 25.4 / 6.0,
        "px": 25.4 / 96.0,
        "": 25.4 / 96.0,
    }
    return num * factors.get(unit, 25.4 / 96.0)


def _strip_ns(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def parse_svg(
    svg_bytes: bytes,
    layer_id: str,
    role: LayerRole = "vector_art",
) -> Tuple[List[TraceSegment], List[PadFeature], List[OutlinePolygon], List[str]]:
    """Parse SVG paths, circles, rects, lines, polylines, and polygons in mm."""
    warnings: List[str] = []
    traces: List[TraceSegment] = []
    pads: List[PadFeature] = []
    outlines: List[OutlinePolygon] = []

    root = ET.fromstring(svg_bytes.decode("utf-8", errors="ignore"))

    # Determine scale from width/height & viewBox
    w_mm = _parse_length_mm(root.attrib.get("width"))
    h_mm = _parse_length_mm(root.attrib.get("height"))
    vb = root.attrib.get("viewBox")
    scale_x = 25.4 / 96.0
    scale_y = 25.4 / 96.0
    vb_h = 0.0
    if vb:
        parts = [float(p) for p in re.split(r"[\s,]+", vb.strip()) if p]
        if len(parts) == 4 and parts[2] > 0 and parts[3] > 0:
            vb_w, vb_h = parts[2], parts[3]
            if w_mm:
                scale_x = w_mm / vb_w
            if h_mm:
                scale_y = h_mm / vb_h
    elif w_mm or h_mm:
        scale_x = 1.0
        scale_y = 1.0

    max_y_svg = vb_h if vb_h > 0 else (h_mm / scale_y if h_mm else 0.0)

    def to_pt(x: float, y: float) -> Point2D:
        yy = (max_y_svg - y) if max_y_svg > 0 else -y
        return Point2D(x=round(x * scale_x, 4), y=round(yy * scale_y, 4))

    for elem in root.iter():
        tag = _strip_ns(elem.tag).lower()
        stroke_w = _parse_length_mm(elem.attrib.get("stroke-width")) or 0.25

        if tag == "path":
            d = elem.attrib.get("d", "").strip()
            if not d:
                continue
            try:
                if HAS_SVGPATHTools and parse_path is not None:
                    path = parse_path(d)
                    for sub in path.continuous_subpaths():
                        pts: List[Point2D] = []
                        steps = max(4, min(64, int(sub.length() / 0.5) + 4))
                        for i in range(steps + 1):
                            c = sub.point(i / steps)
                            pts.append(to_pt(c.real, c.imag))
                        if len(pts) >= 2:
                            if role == "board_outline":
                                outlines.append(
                                    OutlinePolygon(
                                        id=str(uuid.uuid4()),
                                        layer_id=layer_id,
                                        points=pts,
                                        closed=sub.isclosed(),
                                    )
                                )
                            else:
                                traces.append(
                                    TraceSegment(
                                        id=str(uuid.uuid4()),
                                        layer_id=layer_id,
                                        points=pts,
                                        width=round(max(0.1, stroke_w), 3),
                                    )
                                )
                else:
                    # Pure-Python M/L/H/V/Z path fallback (serverless safe without scipy)
                    tokens = re.findall(r"[MLHVZmlhvz]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?", d)
                    pts: List[Point2D] = []
                    cx = cy = 0.0
                    cmd = "M"
                    i = 0
                    while i < len(tokens):
                        tk = tokens[i]
                        if tk.isalpha():
                            cmd = tk
                            i += 1
                            if cmd in ("Z", "z") and pts:
                                pts.append(pts[0])
                            continue
                        if cmd in ("M", "L", "m", "l") and i + 1 < len(tokens):
                            vx, vy = float(tokens[i]), float(tokens[i + 1])
                            i += 2
                            if cmd.islower():
                                cx += vx
                                cy += vy
                            else:
                                cx, cy = vx, vy
                            if cmd in ("M", "m") and len(pts) >= 2:
                                traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=round(max(0.1, stroke_w), 3)))
                                pts = []
                            pts.append(to_pt(cx, cy))
                        elif cmd in ("H", "h"):
                            vx = float(tokens[i])
                            i += 1
                            cx = cx + vx if cmd == "h" else vx
                            pts.append(to_pt(cx, cy))
                        elif cmd in ("V", "v"):
                            vy = float(tokens[i])
                            i += 1
                            cy = cy + vy if cmd == "v" else vy
                            pts.append(to_pt(cx, cy))
                        else:
                            i += 1
                    if len(pts) >= 2:
                        traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=round(max(0.1, stroke_w), 3)))
            except Exception as exc:
                warnings.append(f"Skipped malformed SVG path: {exc}")

        elif tag == "circle":
            cx = float(elem.attrib.get("cx", 0))
            cy = float(elem.attrib.get("cy", 0))
            r = float(elem.attrib.get("r", 0))
            if r > 0:
                pt = to_pt(cx, cy)
                d_mm = round(2 * r * scale_x, 3)
                if d_mm <= 10.0 and role != "board_outline":
                    pads.append(
                        PadFeature(
                            id=str(uuid.uuid4()),
                            layer_id=layer_id,
                            x=pt.x,
                            y=pt.y,
                            shape="circle",
                            width=d_mm,
                            height=d_mm,
                        )
                    )
                else:
                    pts = [
                        to_pt(cx + r * math.cos(2 * math.pi * k / 32), cy + r * math.sin(2 * math.pi * k / 32))
                        for k in range(33)
                    ]
                    if role == "board_outline":
                        outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=True))
                    else:
                        traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=stroke_w))

        elif tag == "rect":
            x = float(elem.attrib.get("x", 0))
            y = float(elem.attrib.get("y", 0))
            w = float(elem.attrib.get("width", 0))
            h = float(elem.attrib.get("height", 0))
            if w > 0 and h > 0:
                pts = [to_pt(x, y), to_pt(x + w, y), to_pt(x + w, y + h), to_pt(x, y + h), to_pt(x, y)]
                if role == "board_outline":
                    outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=True))
                else:
                    traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=stroke_w))

        elif tag == "line":
            x1 = float(elem.attrib.get("x1", 0))
            y1 = float(elem.attrib.get("y1", 0))
            x2 = float(elem.attrib.get("x2", 0))
            y2 = float(elem.attrib.get("y2", 0))
            pts = [to_pt(x1, y1), to_pt(x2, y2)]
            if role == "board_outline":
                outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=False))
            else:
                traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=stroke_w))

        elif tag in ("polyline", "polygon"):
            raw = elem.attrib.get("points", "").strip()
            nums = [float(n) for n in re.split(r"[\s,]+", raw) if n]
            pts = [to_pt(nums[i], nums[i + 1]) for i in range(0, len(nums) - 1, 2)]
            if len(pts) >= 2:
                if tag == "polygon":
                    pts.append(pts[0])
                if role == "board_outline":
                    outlines.append(
                        OutlinePolygon(
                            id=str(uuid.uuid4()),
                            layer_id=layer_id,
                            points=pts,
                            closed=(tag == "polygon"),
                        )
                    )
                else:
                    traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, width=stroke_w))

    return traces, pads, outlines, warnings
