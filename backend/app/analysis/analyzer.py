"""PCB intelligence and analysis engine: geometry normalization, bounds calculation, and diagnostic reporting."""
from __future__ import annotations

from typing import List, Tuple

from ..models import AnalysisReport, FileClassification, PCBGeometry


def compute_geometry_bounds(geom: PCBGeometry) -> PCBGeometry:
    """Recompute exact bounding box and per-layer feature counts without altering aspect ratio."""
    xs: List[float] = []
    ys: List[float] = []

    for tr in geom.traces:
        for p in tr.points:
            xs.append(p.x)
            ys.append(p.y)
    for pad in geom.pads:
        hw = pad.width / 2.0
        hh = pad.height / 2.0
        xs.extend([pad.x - hw, pad.x + hw])
        ys.extend([pad.y - hh, pad.y + hh])
    for hole in geom.holes:
        r = hole.diameter / 2.0
        xs.extend([hole.x - r, hole.x + r])
        ys.extend([hole.y - r, hole.y + r])
    for reg in geom.regions:
        for p in reg.points:
            xs.append(p.x)
            ys.append(p.y)
    for out in geom.outlines:
        for p in out.points:
            xs.append(p.x)
            ys.append(p.y)

    if xs and ys:
        min_x = min(xs)
        max_x = max(xs)
        min_y = min(ys)
        max_y = max(ys)
        geom.min_x = round(min_x, 3)
        geom.min_y = round(min_y, 3)
        geom.max_x = round(max_x, 3)
        geom.max_y = round(max_y, 3)
        geom.width = round(max_x - min_x, 3)
        geom.height = round(max_y - min_y, 3)
    else:
        geom.min_x = geom.min_y = geom.max_x = geom.max_y = geom.width = geom.height = 0.0

    # Update per-layer counts
    for layer in geom.layers:
        lid = layer.id
        layer.trace_count = sum(1 for t in geom.traces if t.layer_id == lid)
        layer.pad_count = sum(1 for p in geom.pads if p.layer_id == lid)
        layer.hole_count = sum(1 for h in geom.holes if h.layer_id == lid)
        layer.region_count = sum(1 for r in geom.regions if r.layer_id == lid)
        layer.outline_count = sum(1 for o in geom.outlines if o.layer_id == lid)

    return geom


def normalize_to_origin(geom: PCBGeometry, margin_x: float = 0.0, margin_y: float = 0.0) -> PCBGeometry:
    """Shift geometry so its bottom-left corner starts at (margin_x, margin_y), preserving exact scale."""
    geom = compute_geometry_bounds(geom)
    dx = margin_x - geom.min_x
    dy = margin_y - geom.min_y
    if abs(dx) < 1e-6 and abs(dy) < 1e-6:
        return geom

    for tr in geom.traces:
        for p in tr.points:
            p.x = round(p.x + dx, 4)
            p.y = round(p.y + dy, 4)
    for pad in geom.pads:
        pad.x = round(pad.x + dx, 4)
        pad.y = round(pad.y + dy, 4)
    for hole in geom.holes:
        hole.x = round(hole.x + dx, 4)
        hole.y = round(hole.y + dy, 4)
    for reg in geom.regions:
        for p in reg.points:
            p.x = round(p.x + dx, 4)
            p.y = round(p.y + dy, 4)
        for hole_ring in reg.holes:
            for p in hole_ring:
                p.x = round(p.x + dx, 4)
                p.y = round(p.y + dy, 4)
    for out in geom.outlines:
        for p in out.points:
            p.x = round(p.x + dx, 4)
            p.y = round(p.y + dy, 4)

    return compute_geometry_bounds(geom)


def analyze_pcb(
    geom: PCBGeometry,
    files: List[FileClassification],
    extra_warnings: List[str] | None = None,
) -> AnalysisReport:
    """Generate an honest, format-aware PCB analysis report without fabricating missing data."""
    geom = compute_geometry_bounds(geom)
    errors: List[str] = []
    missing: List[str] = []
    recs: List[str] = []

    trace_count = len(geom.traces)
    pad_count = len(geom.pads)
    hole_count = len(geom.holes)
    region_count = len(geom.regions)
    has_outline = len(geom.outlines) > 0
    layer_count = len(geom.layers)
    area = round(geom.width * geom.height, 2)

    total_features = trace_count + pad_count + hole_count + region_count
    if total_features == 0 and not has_outline:
        errors.append("No valid PCB geometry (traces, pads, holes, or outlines) was extracted.")

    if not has_outline:
        missing.append("Board outline / Edge.Cuts layer not detected.")
        recs.append("Add or verify a board outline before running Board Outline or isolation milling.")

    source_formats = sorted({f.detected_format for f in files if f.detected_format != "unknown"})
    if not source_formats:
        source_formats = sorted({l.source_format for l in geom.layers if l.source_format != "unknown"})

    has_gerber = "gerber" in source_formats
    has_excellon = "excellon" in source_formats
    has_raster = any(fmt in source_formats for fmt in ("png", "jpg"))
    has_stl = "stl" in source_formats

    if has_gerber and not has_excellon and hole_count == 0:
        missing.append("Excellon drill file (.drl/.xln) missing — drill coordinates unavailable.")
        recs.append("Upload the Excellon drill file if through-hole drilling is required.")

    if has_raster:
        missing.append("Raster images lack exact CAD scale, electrical netlists, and dedicated drill layers.")
        recs.append("Verify pixel-to-mm dimensions and inspect thresholded traces in the PCB Editor.")

    if has_stl:
        missing.append("STL 3D meshes lack copper trace layers, solder masks, and electrical pad definitions.")
        recs.append("Verify the projected surface or Z-slice before converting to drawing or outline paths.")

    if geom.width > 500 or geom.height > 500:
        errors.append(
            f"Unusually large board dimensions ({geom.width:.1f} x {geom.height:.1f} mm). Check unit scale (inch vs mm)."
        )

    # Complexity classification
    if total_features < 50:
        complexity = "Low"
    elif total_features < 250:
        complexity = "Medium"
    elif total_features < 1000:
        complexity = "High"
    else:
        complexity = "Very High"

    # Honest confidence calculation
    if files:
        avg_conf = sum(f.confidence for f in files) / len(files)
    elif geom.layers:
        avg_conf = sum(l.confidence for l in geom.layers) / len(geom.layers)
    else:
        avg_conf = 0.0

    if total_features == 0 and not has_outline:
        avg_conf = min(avg_conf, 0.25)
    elif has_gerber and has_outline:
        avg_conf = max(avg_conf, 0.92)
    elif has_raster or has_stl:
        avg_conf = min(avg_conf, 0.68)

    confidence = round(max(0.0, min(1.0, avg_conf)), 2)
    if confidence >= 0.85:
        conf_label = "High"
    elif confidence >= 0.65:
        conf_label = "Moderate"
    else:
        conf_label = "Low - Verification Required"

    if extra_warnings:
        for w in extra_warnings:
            if w not in recs:
                recs.append(w)

    return AnalysisReport(
        pcb_width=geom.width,
        pcb_height=geom.height,
        pcb_area=area,
        trace_count=trace_count,
        pad_count=pad_count,
        hole_count=hole_count,
        region_count=region_count,
        has_board_outline=has_outline,
        layer_count=layer_count,
        estimated_complexity=complexity,
        confidence_level=confidence,
        confidence_label=conf_label,
        source_formats=source_formats,
        detected_errors=errors,
        missing_information=missing,
        recommendations=recs,
    )
