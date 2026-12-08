"""Deterministic RS-274X Gerber parser for traces, pads, copper regions, and board outlines."""
from __future__ import annotations

import math
import re
import uuid
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from ..models import CopperRegion, LayerRole, OutlinePolygon, PadFeature, Point2D, TraceSegment


@dataclass
class Aperture:
    code: int
    shape: str  # C, R, O, P, MACRO
    params: List[float]

    @property
    def width(self) -> float:
        return self.params[0] if self.params else 0.25

    @property
    def height(self) -> float:
        if len(self.params) >= 2 and self.shape in ("R", "O"):
            return self.params[1]
        return self.width


def _parse_coord(raw: str, int_digits: int, dec_digits: int, zero_omit: str, unit_scale: float) -> float:
    sign = 1.0
    if raw.startswith("-"):
        sign = -1.0
        raw = raw[1:]
    elif raw.startswith("+"):
        raw = raw[1:]

    if "." in raw:
        return sign * float(raw) * unit_scale

    total = int_digits + dec_digits
    if zero_omit == "L":
        raw = raw.zfill(total)
    elif zero_omit == "T":
        raw = raw.ljust(total, "0")
    else:
        raw = raw.zfill(total)

    val = int(raw) / (10 ** dec_digits)
    return sign * val * unit_scale


def _interpolate_arc(
    sx: float,
    sy: float,
    ex: float,
    ey: float,
    i_off: float,
    j_off: float,
    cw: bool,
    multi_quadrant: bool,
    steps: int = 24,
) -> List[Point2D]:
    cx = sx + i_off
    cy = sy + j_off
    r = math.hypot(sx - cx, sy - cy)
    if r < 1e-6:
        return [Point2D(x=sx, y=sy), Point2D(x=ex, y=ey)]

    a0 = math.atan2(sy - cy, sx - cx)
    a1 = math.atan2(ey - cy, ex - cx)

    if not multi_quadrant:
        # Single-quadrant arcs: pick center signs if needed, fallback to shortest valid sweep
        pass

    if cw:
        if a1 >= a0:
            a1 -= 2.0 * math.pi
        if abs(sx - ex) < 1e-5 and abs(sy - ey) < 1e-5:
            a1 = a0 - 2.0 * math.pi
    else:
        if a1 <= a0:
            a1 += 2.0 * math.pi
        if abs(sx - ex) < 1e-5 and abs(sy - ey) < 1e-5:
            a1 = a0 + 2.0 * math.pi

    pts: List[Point2D] = []
    for k in range(steps + 1):
        t = k / steps
        ang = a0 + (a1 - a0) * t
        pts.append(Point2D(x=round(cx + r * math.cos(ang), 4), y=round(cy + r * math.sin(ang), 4)))
    return pts


def parse_gerber(
    content: str,
    layer_id: str,
    role: LayerRole = "top_copper",
) -> Tuple[List[TraceSegment], List[PadFeature], List[CopperRegion], List[OutlinePolygon], List[str]]:
    """Parse RS-274X Gerber text into geometric primitives in millimeters."""
    traces: List[TraceSegment] = []
    pads: List[PadFeature] = []
    regions: List[CopperRegion] = []
    outlines: List[OutlinePolygon] = []
    warnings: List[str] = []

    int_digits = 2
    dec_digits = 4
    zero_omit = "L"  # L = leading omitted, T = trailing omitted
    unit_scale = 1.0  # mm
    abs_mode = True
    interp_mode = "G01"  # G01 linear, G02 CW, G03 CCW
    multi_quadrant = False
    in_region = False
    region_pts: List[Point2D] = []
    polarity_dark = True

    apertures: Dict[int, Aperture] = {}
    current_ap: Optional[Aperture] = None
    cur_x = 0.0
    cur_y = 0.0
    current_stroke: List[Point2D] = []
    last_d_code = 2

    # Clean newlines inside extended blocks
    cleaned = content.replace("\r", "").replace("\n", "")
    # Split extended parameter blocks (%...%) and normal commands (* delimited)
    tokens: List[str] = []
    idx = 0
    n = len(cleaned)
    while idx < n:
        if cleaned[idx] == "%":
            end = cleaned.find("%", idx + 1)
            if end == -1:
                break
            tokens.append(cleaned[idx : end + 1])
            idx = end + 1
        else:
            end = cleaned.find("*", idx)
            if end == -1:
                rem = cleaned[idx:].strip()
                if rem:
                    tokens.append(rem)
                break
            cmd = cleaned[idx:end].strip()
            if cmd:
                tokens.append(cmd)
            idx = end + 1

    def flush_stroke() -> None:
        nonlocal current_stroke
        if len(current_stroke) >= 2:
            if role == "board_outline":
                closed = (
                    math.hypot(current_stroke[0].x - current_stroke[-1].x, current_stroke[0].y - current_stroke[-1].y)
                    < 0.05
                )
                outlines.append(
                    OutlinePolygon(
                        id=str(uuid.uuid4()),
                        layer_id=layer_id,
                        points=current_stroke,
                        closed=closed,
                    )
                )
            else:
                width = current_ap.width if current_ap else 0.25
                traces.append(
                    TraceSegment(
                        id=str(uuid.uuid4()),
                        layer_id=layer_id,
                        points=current_stroke,
                        width=round(max(width, 0.05), 4),
                    )
                )
        current_stroke = []

    for tok in tokens:
        if tok.startswith("%") and tok.endswith("%"):
            inner = tok[1:-1]
            for sub in inner.split("*"):
                sub = sub.strip()
                if not sub:
                    continue
                if sub.startswith("FS"):
                    # e.g., FSLAX24Y24 or FSTAX35Y35
                    if "T" in sub[2:4]:
                        zero_omit = "T"
                    else:
                        zero_omit = "L"
                    m = re.search(r"X(\d)(\d)Y(\d)(\d)", sub)
                    if m:
                        int_digits = int(m.group(1))
                        dec_digits = int(m.group(2))
                elif sub.startswith("MO"):
                    if "IN" in sub:
                        unit_scale = 25.4
                    elif "MM" in sub:
                        unit_scale = 1.0
                elif sub.startswith("LP"):
                    polarity_dark = sub.endswith("D")
                elif sub.startswith("ADD"):
                    # e.g., ADD10C,0.25 or ADD11R,1.6X1.2
                    m = re.match(r"ADD(\d+)([A-Za-z_][A-Za-z0-9_]*),?(.*)", sub)
                    if m:
                        code = int(m.group(1))
                        shape = m.group(2).upper()
                        raw_params = m.group(3)
                        params: List[float] = []
                        if raw_params:
                            for p in raw_params.split("X"):
                                try:
                                    params.append(float(p) * unit_scale)
                                except ValueError:
                                    pass
                        if shape not in ("C", "R", "O", "P"):
                            # Custom macro aperture fallback
                            if not params:
                                params = [0.8 * unit_scale]
                            shape = "MACRO"
                        apertures[code] = Aperture(code=code, shape=shape, params=params)
                elif sub.startswith("AM"):
                    # Macro definition; recorded silently
                    pass
            continue

        # Comment
        if tok.startswith("G04") or tok.startswith("G4"):
            continue
        if tok.startswith("M02") or tok.startswith("M2"):
            flush_stroke()
            break

        # Parse G-codes in the command
        g_matches = re.findall(r"G(\d{1,2})", tok)
        for gm in g_matches:
            gnum = int(gm)
            if gnum == 1:
                interp_mode = "G01"
            elif gnum == 2:
                interp_mode = "G02"
            elif gnum == 3:
                interp_mode = "G03"
            elif gnum == 36:
                flush_stroke()
                in_region = True
                region_pts = []
            elif gnum == 37:
                if in_region and len(region_pts) >= 3 and polarity_dark:
                    if role == "board_outline":
                        outlines.append(
                            OutlinePolygon(
                                id=str(uuid.uuid4()),
                                layer_id=layer_id,
                                points=region_pts,
                                closed=True,
                            )
                        )
                    else:
                        regions.append(
                            CopperRegion(
                                id=str(uuid.uuid4()),
                                layer_id=layer_id,
                                points=region_pts,
                            )
                        )
                in_region = False
                region_pts = []
            elif gnum == 70:
                unit_scale = 25.4
            elif gnum == 71:
                unit_scale = 1.0
            elif gnum == 74:
                multi_quadrant = False
            elif gnum == 75:
                multi_quadrant = True
            elif gnum == 90:
                abs_mode = True
            elif gnum == 91:
                abs_mode = False

        # Check aperture selection (D10+)
        d_match = re.search(r"D(\d+)$", tok)
        d_code: Optional[int] = int(d_match.group(1)) if d_match else None
        if d_code is not None and d_code >= 10:
            flush_stroke()
            current_ap = apertures.get(d_code)
            if current_ap is None:
                warnings.append(f"Referenced undefined aperture D{d_code}; defaulting to 0.25 mm.")
                current_ap = Aperture(code=d_code, shape="C", params=[0.25])
            continue

        # Extract coordinates X, Y, I, J
        xm = re.search(r"X([+-]?[\d.]+)", tok)
        ym = re.search(r"Y([+-]?[\d.]+)", tok)
        im = re.search(r"I([+-]?[\d.]+)", tok)
        jm = re.search(r"J([+-]?[\d.]+)", tok)

        if xm is None and ym is None and im is None and jm is None:
            continue

        nx = cur_x
        ny = cur_y
        if xm:
            vx = _parse_coord(xm.group(1), int_digits, dec_digits, zero_omit, unit_scale)
            nx = vx if abs_mode else cur_x + vx
        if ym:
            vy = _parse_coord(ym.group(1), int_digits, dec_digits, zero_omit, unit_scale)
            ny = vy if abs_mode else cur_y + vy

        i_off = _parse_coord(im.group(1), int_digits, dec_digits, zero_omit, unit_scale) if im else 0.0
        j_off = _parse_coord(jm.group(1), int_digits, dec_digits, zero_omit, unit_scale) if jm else 0.0

        op = d_code if d_code in (1, 2, 3) else last_d_code
        if d_code in (1, 2, 3):
            last_d_code = d_code

        if not polarity_dark:
            cur_x, cur_y = nx, ny
            continue

        if in_region:
            if op == 2:
                if not region_pts:
                    region_pts.append(Point2D(x=round(nx, 4), y=round(ny, 4)))
            elif op == 1:
                if interp_mode == "G01":
                    if not region_pts:
                        region_pts.append(Point2D(x=round(cur_x, 4), y=round(cur_y, 4)))
                    region_pts.append(Point2D(x=round(nx, 4), y=round(ny, 4)))
                else:
                    arc_pts = _interpolate_arc(cur_x, cur_y, nx, ny, i_off, j_off, interp_mode == "G02", multi_quadrant)
                    if not region_pts:
                        region_pts.extend(arc_pts)
                    else:
                        region_pts.extend(arc_pts[1:])
        else:
            if op == 2:
                flush_stroke()
                current_stroke = [Point2D(x=round(nx, 4), y=round(ny, 4))]
            elif op == 1:
                if not current_stroke:
                    current_stroke = [Point2D(x=round(cur_x, 4), y=round(cur_y, 4))]
                if interp_mode == "G01":
                    current_stroke.append(Point2D(x=round(nx, 4), y=round(ny, 4)))
                else:
                    arc_pts = _interpolate_arc(cur_x, cur_y, nx, ny, i_off, j_off, interp_mode == "G02", multi_quadrant)
                    current_stroke.extend(arc_pts[1:])
            elif op == 3:
                flush_stroke()
                ap = current_ap or Aperture(code=10, shape="C", params=[1.2])
                shape_map = {"C": "circle", "R": "rect", "O": "obround", "P": "polygon", "MACRO": "circle"}
                pads.append(
                    PadFeature(
                        id=str(uuid.uuid4()),
                        layer_id=layer_id,
                        x=round(nx, 4),
                        y=round(ny, 4),
                        shape=shape_map.get(ap.shape, "circle"),  # type: ignore
                        width=round(max(ap.width, 0.1), 4),
                        height=round(max(ap.height, 0.1), 4),
                    )
                )

        cur_x, cur_y = nx, ny

    flush_stroke()

    # Merge connected outline segments into closed loops when role is board_outline
    if role == "board_outline" and len(outlines) > 1:
        outlines = _merge_outline_segments(outlines, layer_id)

    return traces, pads, regions, outlines, warnings


def _merge_outline_segments(outlines: List[OutlinePolygon], layer_id: str) -> List[OutlinePolygon]:
    """Attempt to stitch contiguous outline segments into closed board outline polygons."""
    chains: List[List[Point2D]] = [list(o.points) for o in outlines if len(o.points) >= 2]
    merged: List[List[Point2D]] = []
    tol = 0.08

    while chains:
        cur = chains.pop(0)
        changed = True
        while changed:
            changed = False
            for idx, seg in enumerate(chains):
                if math.hypot(cur[-1].x - seg[0].x, cur[-1].y - seg[0].y) <= tol:
                    cur.extend(seg[1:])
                    chains.pop(idx)
                    changed = True
                    break
                if math.hypot(cur[-1].x - seg[-1].x, cur[-1].y - seg[-1].y) <= tol:
                    cur.extend(list(reversed(seg[:-1])))
                    chains.pop(idx)
                    changed = True
                    break
                if math.hypot(cur[0].x - seg[-1].x, cur[0].y - seg[-1].y) <= tol:
                    cur = seg[:-1] + cur
                    chains.pop(idx)
                    changed = True
                    break
                if math.hypot(cur[0].x - seg[0].x, cur[0].y - seg[0].y) <= tol:
                    cur = list(reversed(seg[1:])) + cur
                    chains.pop(idx)
                    changed = True
                    break
        merged.append(cur)

    result: List[OutlinePolygon] = []
    for pts in merged:
        closed = math.hypot(pts[0].x - pts[-1].x, pts[0].y - pts[-1].y) <= tol
        result.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=closed))
    return result
