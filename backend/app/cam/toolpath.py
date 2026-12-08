"""Automatic CNC toolpath generation engine for PCB Drawing, Isolation Routing, Drilling, and Board Outline."""
from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

from ..models import PCBGeometry, Point2D, ToolpathConfig, ToolpathMove, ToolpathResult


def _dist(ax: float, ay: float, bx: float, by: float) -> float:
    return math.hypot(bx - ax, by - ay)


def _order_paths_nearest(paths: List[List[Tuple[float, float]]], start_x: float = 0.0, start_y: float = 0.0) -> List[List[Tuple[float, float]]]:
    """Greedy nearest-neighbor path ordering (with reversal allowed) to minimize air-travel."""
    remaining = [p for p in paths if len(p) >= 2]
    ordered: List[List[Tuple[float, float]]] = []
    cx, cy = start_x, start_y

    while remaining:
        best_idx = 0
        best_rev = False
        best_d = float("inf")
        for i, p in enumerate(remaining):
            d_fwd = _dist(cx, cy, p[0][0], p[0][1])
            if d_fwd < best_d:
                best_d = d_fwd
                best_idx = i
                best_rev = False
            d_rev = _dist(cx, cy, p[-1][0], p[-1][1])
            if d_rev < best_d:
                best_d = d_rev
                best_idx = i
                best_rev = True
        chosen = remaining.pop(best_idx)
        if best_rev:
            chosen = list(reversed(chosen))
        ordered.append(chosen)
        cx, cy = chosen[-1]
    return ordered


def _circle_poly(cx: float, cy: float, r: float, steps: int = 20) -> List[Tuple[float, float]]:
    return [
        (round(cx + r * math.cos(2 * math.pi * k / steps), 4), round(cy + r * math.sin(2 * math.pi * k / steps), 4))
        for k in range(steps + 1)
    ]


def _rect_poly(cx: float, cy: float, w: float, h: float) -> List[Tuple[float, float]]:
    hw, hh = w / 2.0, h / 2.0
    return [
        (round(cx - hw, 4), round(cy - hh, 4)),
        (round(cx + hw, 4), round(cy - hh, 4)),
        (round(cx + hw, 4), round(cy + hh, 4)),
        (round(cx - hw, 4), round(cy + hh, 4)),
        (round(cx - hw, 4), round(cy - hh, 4)),
    ]


def _transform_point(
    x: float,
    y: float,
    min_x: float,
    min_y: float,
    scale_x: float,
    scale_y: float,
    origin_x: float,
    origin_y: float,
) -> Tuple[float, float]:
    return (
        round((x - min_x) * scale_x + origin_x, 4),
        round((y - min_y) * scale_y + origin_y, 4),
    )


def generate_toolpath(
    geom: PCBGeometry,
    config: ToolpathConfig,
    machine_profile: Dict[str, Any],
) -> ToolpathResult:
    """Generate validated CNC toolpath moves for the chosen manufacturing mode."""
    warnings: List[str] = []
    errors: List[str] = []

    # Validate machine & tool compatibility
    supports_milling = bool(machine_profile.get("supports_milling", False))
    motor_type = str(machine_profile.get("motor_type", ""))
    driver_type = str(machine_profile.get("driver_type", ""))

    if "ULN2003" in driver_type.upper() and "NEMA 17" in motor_type.upper():
        errors.append(
            "Hardware mismatch: ULN2003 driver boards cannot drive NEMA 17 bipolar stepper motors. Update machine profile."
        )

    if config.mode in ("isolation_routing", "pcb_drilling"):
        if not supports_milling:
            errors.append(
                f"Mode '{config.mode}' requires a milling/drilling-capable machine, but selected profile "
                f"'{machine_profile.get('name', config.machine_profile_id)}' only supports pen/marker plotting."
            )
        if config.tool_type == "pen_marker":
            errors.append(
                f"Invalid tool: 'pen_marker' cannot be used for '{config.mode}'. Select a V-bit, endmill, or drill bit."
            )

    if config.mode == "pcb_drawing" and config.tool_type != "pen_marker":
        warnings.append(
            f"Tool type '{config.tool_type}' selected for PCB Drawing mode; pen/etch-marker is recommended."
        )

    max_feed = float(machine_profile.get("max_feed_rate", 2000.0))
    max_travel = float(machine_profile.get("max_travel_rate", 3000.0))
    if config.draw_speed > max_feed:
        warnings.append(
            f"Draw/feed speed ({config.draw_speed} mm/min) exceeds machine limit ({max_feed} mm/min)."
        )
    if config.travel_speed > max_travel:
        warnings.append(
            f"Travel speed ({config.travel_speed} mm/min) exceeds machine limit ({max_travel} mm/min)."
        )

    # Determine layer filter
    active_layer_ids = set(config.included_layers) if config.included_layers else {l.id for l in geom.layers if l.visible}

    src_w = geom.width if geom.width > 0 else 1.0
    src_h = geom.height if geom.height > 0 else 1.0
    scale_x = (config.target_width / src_w) if (config.target_width and config.target_width > 0) else 1.0
    scale_y = (config.target_height / src_h) if (config.target_height and config.target_height > 0) else 1.0

    if abs(scale_x - scale_y) > 0.01:
        warnings.append(
            f"Non-uniform scaling applied (X={scale_x:.3f}x, Y={scale_y:.3f}x). PCB aspect ratio is altered."
        )

    def xform(x: float, y: float) -> Tuple[float, float]:
        return _transform_point(x, y, geom.min_x, geom.min_y, scale_x, scale_y, config.origin_x, config.origin_y)

    moves: List[ToolpathMove] = []
    safe_z = round(config.safe_z, 3)

    # --- MODE A: PCB DRAWING (PEN / ETCHING MARKER) ---
    if config.mode == "pcb_drawing":
        raw_paths: List[List[Tuple[float, float]]] = []
        for tr in geom.traces:
            if tr.layer_id in active_layer_ids and len(tr.points) >= 2:
                raw_paths.append([xform(p.x, p.y) for p in tr.points])

        for pad in geom.pads:
            if pad.layer_id not in active_layer_ids:
                continue
            px, py = xform(pad.x, pad.y)
            pw = pad.width * scale_x
            ph = pad.height * scale_y
            r = max(pw, ph) / 2.0
            if pad.shape == "rect":
                raw_paths.append(_rect_poly(px, py, pw, ph))
                if config.fill_pads and min(pw, ph) > config.tool_diameter * 1.4:
                    inset = config.tool_diameter * 0.7
                    if pw - inset > 0.2 and ph - inset > 0.2:
                        raw_paths.append(_rect_poly(px, py, pw - inset, ph - inset))
            else:
                raw_paths.append(_circle_poly(px, py, max(0.15, r), steps=18))
                if config.fill_pads and r > config.tool_diameter * 0.8:
                    inner_r = r - config.tool_diameter * 0.65
                    while inner_r >= config.tool_diameter * 0.35:
                        raw_paths.append(_circle_poly(px, py, inner_r, steps=14))
                        inner_r -= config.tool_diameter * 0.65

        for reg in geom.regions:
            if reg.layer_id in active_layer_ids and len(reg.points) >= 3:
                pts = [xform(p.x, p.y) for p in reg.points]
                if pts[0] != pts[-1]:
                    pts.append(pts[0])
                raw_paths.append(pts)

        # Include outline lightly if user selected outline layer in drawing mode
        for out in geom.outlines:
            if out.layer_id in active_layer_ids and len(out.points) >= 2:
                raw_paths.append([xform(p.x, p.y) for p in out.points])

        ordered = _order_paths_nearest(raw_paths, config.origin_x, config.origin_y)
        work_z = round(config.working_z, 3)
        for path in ordered:
            sx, sy = path[0]
            moves.append(ToolpathMove(x=sx, y=sy, z=safe_z, move_type="travel", feed=config.travel_speed, tool_down=False))
            moves.append(ToolpathMove(x=sx, y=sy, z=work_z, move_type="draw", feed=config.draw_speed, tool_down=True))
            for pt in path[1:]:
                moves.append(ToolpathMove(x=pt[0], y=pt[1], z=work_z, move_type="draw", feed=config.draw_speed, tool_down=True))
            ex, ey = path[-1]
            moves.append(ToolpathMove(x=ex, y=ey, z=safe_z, move_type="travel", feed=config.travel_speed, tool_down=False))

    # --- MODE B: PCB ISOLATION ROUTING ---
    elif config.mode == "isolation_routing":
        copper_shapes = []
        for tr in geom.traces:
            if tr.layer_id in active_layer_ids and len(tr.points) >= 2:
                pts = [xform(p.x, p.y) for p in tr.points]
                half_w = max(0.08, (tr.width * ((scale_x + scale_y) / 2.0)) / 2.0)
                copper_shapes.append(LineString(pts).buffer(half_w, cap_style=1, join_style=1))

        for pad in geom.pads:
            if pad.layer_id not in active_layer_ids:
                continue
            px, py = xform(pad.x, pad.y)
            pw = pad.width * scale_x
            ph = pad.height * scale_y
            if pad.shape == "rect":
                copper_shapes.append(box(px - pw / 2, py - ph / 2, px + pw / 2, py + ph / 2))
            else:
                copper_shapes.append(Polygon(_circle_poly(px, py, max(0.15, max(pw, ph) / 2.0), steps=18)))

        for reg in geom.regions:
            if reg.layer_id in active_layer_ids and len(reg.points) >= 3:
                poly = Polygon([xform(p.x, p.y) for p in reg.points])
                if poly.is_valid and not poly.is_empty:
                    copper_shapes.append(poly)

        if not copper_shapes:
            warnings.append("No copper traces, pads, or regions found in selected layers for isolation routing.")
        else:
            union_copper = unary_union(copper_shapes)
            passes = max(1, config.passes)
            step_over = max(0.05, config.step_over)
            tool_r = max(0.05, config.tool_diameter / 2.0)
            work_z = round(-abs(config.cutting_depth), 3)

            for p_idx in range(passes):
                offset_dist = tool_r + p_idx * step_over
                iso_geom = union_copper.buffer(offset_dist, join_style=1)
                iso_polys = [iso_geom] if iso_geom.geom_type == "Polygon" else list(getattr(iso_geom, "geoms", []))
                iso_paths: List[List[Tuple[float, float]]] = []
                for poly in iso_polys:
                    if poly.geom_type != "Polygon" or poly.is_empty:
                        continue
                    ext = [(round(c[0], 4), round(c[1], 4)) for c in poly.exterior.coords]
                    if len(ext) >= 3:
                        iso_paths.append(ext)
                    for interior in poly.interiors:
                        hole_ring = [(round(c[0], 4), round(c[1], 4)) for c in interior.coords]
                        if len(hole_ring) >= 3:
                            iso_paths.append(hole_ring)

                ordered = _order_paths_nearest(iso_paths, config.origin_x, config.origin_y)
                for path in ordered:
                    sx, sy = path[0]
                    moves.append(ToolpathMove(x=sx, y=sy, z=safe_z, move_type="travel", feed=config.travel_speed, tool_down=False))
                    moves.append(ToolpathMove(x=sx, y=sy, z=work_z, move_type="mill", feed=config.draw_speed, tool_down=True))
                    for pt in path[1:]:
                        moves.append(ToolpathMove(x=pt[0], y=pt[1], z=work_z, move_type="mill", feed=config.draw_speed, tool_down=True))
                    ex, ey = path[-1]
                    moves.append(ToolpathMove(x=ex, y=ey, z=safe_z, move_type="travel", feed=config.travel_speed, tool_down=False))

    # --- MODE C: PCB DRILLING ---
    elif config.mode == "pcb_drilling":
        drill_pts: List[Tuple[float, float, float]] = []
        for h in geom.holes:
            if not config.included_layers or h.layer_id in active_layer_ids:
                hx, hy = xform(h.x, h.y)
                drill_pts.append((hx, hy, h.diameter))

        if not drill_pts:
            warnings.append("No drill holes found. Upload an Excellon (.drl/.xln) file or add holes in the PCB Editor.")
        else:
            # Nearest-neighbor sort
            cx, cy = config.origin_x, config.origin_y
            rem = list(drill_pts)
            work_z = round(-abs(config.cutting_depth), 3)
            while rem:
                rem.sort(key=lambda item: _dist(cx, cy, item[0], item[1]))
                hx, hy, hdiam = rem.pop(0)
                if config.tool_diameter > hdiam + 0.15:
                    warnings.append(
                        f"Selected drill bit ({config.tool_diameter} mm) is larger than hole ({hdiam} mm) at ({hx}, {hy})."
                    )
                moves.append(ToolpathMove(x=hx, y=hy, z=safe_z, move_type="travel", feed=config.travel_speed, tool_down=False))
                moves.append(ToolpathMove(x=hx, y=hy, z=work_z, move_type="drill", feed=min(config.draw_speed, 300.0), tool_down=True))
                moves.append(ToolpathMove(x=hx, y=hy, z=safe_z, move_type="travel", feed=config.travel_speed, tool_down=False))
                cx, cy = hx, hy

    # --- MODE D: BOARD OUTLINE ---
    elif config.mode == "board_outline":
        if not geom.outlines:
            errors.append("No board outline geometry exists. Add or verify a board outline before generating outline toolpaths.")
        else:
            out_paths = [[xform(p.x, p.y) for p in o.points] for o in geom.outlines if len(o.points) >= 2]
            ordered = _order_paths_nearest(out_paths, config.origin_x, config.origin_y)
            passes = max(1, config.passes)
            depth_per_pass = abs(config.cutting_depth) / passes if config.tool_type != "pen_marker" else 0.0
            for p_idx in range(passes):
                z_cut = round(config.working_z, 3) if config.tool_type == "pen_marker" else round(-(p_idx + 1) * depth_per_pass, 3)
                for path in ordered:
                    sx, sy = path[0]
                    moves.append(ToolpathMove(x=sx, y=sy, z=safe_z, move_type="travel", feed=config.travel_speed, tool_down=False))
                    moves.append(ToolpathMove(x=sx, y=sy, z=z_cut, move_type="outline", feed=config.draw_speed, tool_down=True))
                    for pt in path[1:]:
                        moves.append(ToolpathMove(x=pt[0], y=pt[1], z=z_cut, move_type="outline", feed=config.draw_speed, tool_down=True))
                    ex, ey = path[-1]
                    moves.append(ToolpathMove(x=ex, y=ey, z=safe_z, move_type="travel", feed=config.travel_speed, tool_down=False))

    # Calculate bounds, distances, and workspace validation
    if moves:
        xs = [m.x for m in moves]
        ys = [m.y for m in moves]
        min_mx, max_mx = min(xs), max(xs)
        min_my, max_my = min(ys), max(ys)
    else:
        min_mx = max_mx = min_my = max_my = 0.0
        if not errors:
            warnings.append("Toolpath resulted in 0 moves for the selected layers and mode.")

    work_x = float(machine_profile.get("work_area_x", 150.0))
    work_y = float(machine_profile.get("work_area_y", 150.0))
    if max_mx > work_x or max_my > work_y or min_mx < 0 or min_my < 0:
        errors.append(
            f"Toolpath bounds (X: {min_mx:.1f}..{max_mx:.1f} mm, Y: {min_my:.1f}..{max_my:.1f} mm) "
            f"exceed machine working area ({work_x:.0f} x {work_y:.0f} mm). Scale or reposition PCB."
        )

    total_dist = 0.0
    cut_dist = 0.0
    travel_dist = 0.0
    est_sec = 0.0
    px, py, pz = 0.0, 0.0, safe_z
    for mv in moves:
        d = math.sqrt((mv.x - px) ** 2 + (mv.y - py) ** 2 + (mv.z - pz) ** 2)
        total_dist += d
        if mv.tool_down:
            cut_dist += d
        else:
            travel_dist += d
        feed_mm_s = max(1.0, mv.feed / 60.0)
        est_sec += d / feed_mm_s
        px, py, pz = mv.x, mv.y, mv.z

    return ToolpathResult(
        mode=config.mode,
        moves=moves,
        total_distance_mm=round(total_dist, 2),
        cutting_distance_mm=round(cut_dist, 2),
        travel_distance_mm=round(travel_dist, 2),
        estimated_duration_sec=round(est_sec, 1),
        bounds={
            "min_x": round(min_mx, 2),
            "min_y": round(min_my, 2),
            "max_x": round(max_mx, 2),
            "max_y": round(max_my, 2),
        },
        warnings=warnings,
        errors=errors,
        valid=(len(errors) == 0 and len(moves) > 0),
    )
