"""PDF PCB layout extractor supporting vector paths and embedded raster images via PyMuPDF."""
from __future__ import annotations

import uuid
from typing import Dict, List, Optional, Tuple

try:
    import fitz  # PyMuPDF
    HAS_PYMUPDF = True
except ImportError:
    fitz = None  # type: ignore
    HAS_PYMUPDF = False

from ..models import (
    CopperRegion,
    HoleFeature,
    ImageExtractionOptions,
    OutlinePolygon,
    PDFExtractionOptions,
    PadFeature,
    Point2D,
    TraceSegment,
)
from .image_parser import parse_raster_image

PT_TO_MM = 25.4 / 72.0


def parse_pdf(
    pdf_bytes: bytes,
    layer_id: str,
    options: Optional[PDFExtractionOptions] = None,
) -> Tuple[
    List[TraceSegment],
    List[PadFeature],
    List[HoleFeature],
    List[CopperRegion],
    List[OutlinePolygon],
    Dict[str, object],
    List[str],
]:
    """Extract vector paths (preserving scale) or rasterized page geometry from a PDF."""
    opts = options or PDFExtractionOptions()
    warnings: List[str] = []

    if not HAS_PYMUPDF:
        raise ValueError("PDF vector/raster parsing requires PyMuPDF (run local backend for PDF extraction).")

    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    page_count = len(doc)
    if page_count == 0:
        raise ValueError("PDF contains zero pages.")

    page_idx = max(0, min(opts.page_number - 1, page_count - 1))
    page = doc[page_idx]
    rect = page.rect
    page_w_mm = round(rect.width * PT_TO_MM, 2)
    page_h_mm = round(rect.height * PT_TO_MM, 2)

    traces: List[TraceSegment] = []
    pads: List[PadFeature] = []
    holes: List[HoleFeature] = []
    regions: List[CopperRegion] = []
    outlines: List[OutlinePolygon] = []

    drawings = page.get_drawings() if opts.prefer_vectors else []
    used_mode = "vector"

    if drawings:
        for d in drawings:
            stroke_w = max(0.15, float(d.get("width") or 0.8) * PT_TO_MM)
            items = d.get("items", [])
            pts: List[Point2D] = []
            for item in items:
                op = item[0]
                if op == "l":  # line (p1, p2)
                    p1, p2 = item[1], item[2]
                    if not pts:
                        pts.append(Point2D(x=round(p1.x * PT_TO_MM, 4), y=round((rect.height - p1.y) * PT_TO_MM, 4)))
                    pts.append(Point2D(x=round(p2.x * PT_TO_MM, 4), y=round((rect.height - p2.y) * PT_TO_MM, 4)))
                elif op == "re":  # rect
                    r = item[1]
                    x0, x1 = r.x0 * PT_TO_MM, r.x1 * PT_TO_MM
                    y0, y1 = (rect.height - r.y1) * PT_TO_MM, (rect.height - r.y0) * PT_TO_MM
                    w = abs(x1 - x0)
                    h = abs(y1 - y0)
                    # Ignore full-page background rectangle
                    if w > page_w_mm * 0.92 and h > page_h_mm * 0.92:
                        continue
                    if w < 10.0 and h < 10.0 and d.get("fill") is not None:
                        pads.append(
                            PadFeature(
                                id=str(uuid.uuid4()),
                                layer_id=layer_id,
                                x=round((x0 + x1) / 2, 4),
                                y=round((y0 + y1) / 2, 4),
                                shape="rect",
                                width=round(w, 3),
                                height=round(h, 3),
                            )
                        )
                    else:
                        poly = [
                            Point2D(x=round(x0, 4), y=round(y0, 4)),
                            Point2D(x=round(x1, 4), y=round(y0, 4)),
                            Point2D(x=round(x1, 4), y=round(y1, 4)),
                            Point2D(x=round(x0, 4), y=round(y1, 4)),
                            Point2D(x=round(x0, 4), y=round(y0, 4)),
                        ]
                        traces.append(
                            TraceSegment(
                                id=str(uuid.uuid4()),
                                layer_id=layer_id,
                                points=poly,
                                width=round(stroke_w, 3),
                            )
                        )
                elif op == "c":  # cubic bezier (p1, p2, p3, p4)
                    p1, p2, p3, p4 = item[1], item[2], item[3], item[4]
                    for step in range(1, 9):
                        t = step / 8.0
                        mt = 1.0 - t
                        bx = (mt**3) * p1.x + 3 * (mt**2) * t * p2.x + 3 * mt * (t**2) * p3.x + (t**3) * p4.x
                        by = (mt**3) * p1.y + 3 * (mt**2) * t * p2.y + 3 * mt * (t**2) * p3.y + (t**3) * p4.y
                        pts.append(Point2D(x=round(bx * PT_TO_MM, 4), y=round((rect.height - by) * PT_TO_MM, 4)))
            if len(pts) >= 2:
                traces.append(
                    TraceSegment(
                        id=str(uuid.uuid4()),
                        layer_id=layer_id,
                        points=pts,
                        width=round(stroke_w, 3),
                    )
                )

    if not traces and not pads:
        # Fallback to embedded image / high-DPI page rasterization
        used_mode = "raster_fallback"
        pix = page.get_pixmap(dpi=int(opts.raster_dpi))
        img_bytes = pix.tobytes("png")
        img_opts = ImageExtractionOptions(
            threshold=opts.threshold,
            invert=opts.invert,
            dpi=opts.raster_dpi,
            target_width_mm=page_w_mm,
        )
        traces, pads, holes, regions, outlines, img_meta, img_warnings = parse_raster_image(
            img_bytes, layer_id, img_opts
        )
        warnings.append("PDF contained no vector paths; extracted geometry from rasterized PDF page.")
        warnings.extend(img_warnings)
    else:
        warnings.append(f"Extracted {len(traces)} vector paths from PDF page {page_idx + 1} at 1:1 PDF point scale.")

    meta = {
        "page_count": page_count,
        "selected_page": page_idx + 1,
        "page_width_mm": page_w_mm,
        "page_height_mm": page_h_mm,
        "extraction_mode": used_mode,
    }
    doc.close()
    return traces, pads, holes, regions, outlines, meta, warnings
