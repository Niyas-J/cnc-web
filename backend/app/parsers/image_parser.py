"""OpenCV / Pillow raster image (PNG, JPG) PCB trace, pad, hole, and outline extraction."""
from __future__ import annotations

import base64
import io
import math
import uuid
from typing import Dict, List, Optional, Tuple

try:
    import cv2  # type: ignore
    HAS_CV2 = True
except ImportError:
    cv2 = None  # type: ignore
    HAS_CV2 = False
import numpy as np
from PIL import Image, ImageFilter

from ..models import (
    CopperRegion,
    HoleFeature,
    ImageExtractionOptions,
    OutlinePolygon,
    PadFeature,
    Point2D,
    TraceSegment,
)


def _extract_dpi(img_bytes: bytes, fallback_dpi: float) -> Tuple[float, bool]:
    try:
        with Image.open(io.BytesIO(img_bytes)) as im:
            dpi = im.info.get("dpi")
            if dpi and isinstance(dpi, tuple) and dpi[0] > 10:
                return float(dpi[0]), True
    except Exception:
        pass
    return fallback_dpi, False


def _morphological_skeleton(binary: np.ndarray, max_iters: int = 80) -> np.ndarray:
    """Zhang-Suen-like iterative morphological skeletonization using OpenCV."""
    img = (binary > 0).astype(np.uint8) * 255
    skel = np.zeros(img.shape, np.uint8)
    element = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    for _ in range(max_iters):
        eroded = cv2.erode(img, element)
        temp = cv2.dilate(eroded, element)
        temp = cv2.subtract(img, temp)
        skel = cv2.bitwise_or(skel, temp)
        img = eroded.copy()
        if cv2.countNonZero(img) == 0:
            break
    return skel


def parse_raster_image(
    img_bytes: bytes,
    layer_id: str,
    options: Optional[ImageExtractionOptions] = None,
) -> Tuple[
    List[TraceSegment],
    List[PadFeature],
    List[HoleFeature],
    List[CopperRegion],
    List[OutlinePolygon],
    Dict[str, object],
    List[str],
]:
    """Extract candidate PCB traces, pads, holes, and board boundary from PNG/JPG."""
    opts = options or ImageExtractionOptions()
    warnings: List[str] = []

    if not HAS_CV2:
        # Lightweight Pillow + NumPy fallback for serverless environments
        with Image.open(io.BytesIO(img_bytes)) as pil_img:
            w_px, h_px = pil_img.size
            detected_dpi, has_embedded_dpi = _extract_dpi(img_bytes, opts.dpi)
            mm_per_px = (opts.target_width_mm / float(w_px)) if (opts.target_width_mm and opts.target_width_mm > 0) else (25.4 / float(detected_dpi))
            gray_img = pil_img.convert("L").filter(ImageFilter.MedianFilter(size=3))
            arr_g = np.array(gray_img)
            mask = (arr_g > opts.threshold) if opts.invert else (arr_g < opts.threshold)
            mask_u8 = (mask.astype(np.uint8) * 255)
            buf = io.BytesIO()
            Image.fromarray(mask_u8).save(buf, format="PNG")
            preview_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            # Simple horizontal scanline trace runs on downsampled grid for serverless preview
            step = max(2, min(w_px, h_px) // 120)
            traces: List[TraceSegment] = []
            for py in range(0, h_px, step):
                run_start = None
                for px in range(0, w_px, step):
                    if mask[py, px]:
                        if run_start is None:
                            run_start = px
                    else:
                        if run_start is not None and px - run_start >= step * 2:
                            traces.append(
                                TraceSegment(
                                    id=str(uuid.uuid4()),
                                    layer_id=layer_id,
                                    points=[
                                        Point2D(x=round(run_start * mm_per_px, 3), y=round((h_px - py) * mm_per_px, 3)),
                                        Point2D(x=round(px * mm_per_px, 3), y=round((h_px - py) * mm_per_px, 3)),
                                    ],
                                    width=round(step * mm_per_px, 3),
                                )
                            )
                        run_start = None
            warnings.append("Running in lightweight serverless raster mode (OpenCV contour/skeletonization requires local Python backend).")
            meta = {
                "image_width_px": w_px,
                "image_height_px": h_px,
                "assumed_dpi": detected_dpi,
                "estimated_width_mm": round(w_px * mm_per_px, 2),
                "estimated_height_mm": round(h_px * mm_per_px, 2),
                "threshold_preview_b64": preview_b64,
            }
            return traces, [], [], [], [], meta, warnings

    arr = np.frombuffer(img_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Unable to decode raster image.")

    h_px, w_px = img.shape[:2]
    detected_dpi, has_embedded_dpi = _extract_dpi(img_bytes, opts.dpi)
    if opts.target_width_mm and opts.target_width_mm > 0:
        mm_per_px = opts.target_width_mm / float(w_px)
    else:
        mm_per_px = 25.4 / float(detected_dpi)
        if not has_embedded_dpi:
            warnings.append(
                f"Image lacks embedded DPI metadata; assumed {detected_dpi:.0f} DPI "
                f"({w_px * mm_per_px:.1f} x {h_px * mm_per_px:.1f} mm). Verify dimensions before manufacturing."
            )

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

    # Denoise
    k = max(1, opts.denoise_kernel | 1)
    if k >= 3:
        gray_clean = cv2.medianBlur(gray, k)
    else:
        gray_clean = gray

    # Thresholding: dark copper traces on light background by default -> THRESH_BINARY_INV
    if opts.use_adaptive:
        thresh_type = cv2.THRESH_BINARY if opts.invert else cv2.THRESH_BINARY_INV
        mask = cv2.adaptiveThreshold(
            gray_clean, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, thresh_type, 21, 5
        )
    else:
        thresh_type = cv2.THRESH_BINARY if opts.invert else cv2.THRESH_BINARY_INV
        _, mask = cv2.threshold(gray_clean, opts.threshold, 255, thresh_type)

    # Morphological cleanup
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel, iterations=1)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel, iterations=1)

    # Encode threshold preview for UI verification
    _, preview_png = cv2.imencode(".png", mask)
    preview_b64 = base64.b64encode(preview_png.tobytes()).decode("ascii")

    contours, hierarchy = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)

    traces: List[TraceSegment] = []
    pads: List[PadFeature] = []
    holes: List[HoleFeature] = []
    regions: List[CopperRegion] = []
    outlines: List[OutlinePolygon] = []

    def px_to_mm(px: float, py: float) -> Point2D:
        # Flip Y so bottom-left is (0,0) in CNC coordinates
        return Point2D(
            x=round(px * mm_per_px, 4),
            y=round((h_px - py) * mm_per_px, 4),
        )

    hier = hierarchy[0] if hierarchy is not None else []
    img_area = float(w_px * h_px)

    for idx, cnt in enumerate(contours):
        area = cv2.contourArea(cnt)
        if area < opts.min_contour_area_px:
            continue

        is_inner_hole = len(hier) > idx and hier[idx][3] != -1
        peri = cv2.arcLength(cnt, True)
        if peri < 1e-3:
            continue

        x, y, bw, bh = cv2.boundingRect(cnt)
        circularity = (4.0 * math.pi * area) / (peri * peri)
        aspect = max(bw, bh) / max(1.0, min(bw, bh))

        if is_inner_hole:
            # Inner white hole inside a dark copper pad -> candidate drill hole
            if circularity > 0.55 and bw < w_px * 0.25:
                (cx, cy), radius = cv2.minEnclosingCircle(cnt)
                pt = px_to_mm(cx, cy)
                holes.append(
                    HoleFeature(
                        id=str(uuid.uuid4()),
                        layer_id=layer_id,
                        x=pt.x,
                        y=pt.y,
                        diameter=round(max(2.0 * radius * mm_per_px, 0.3), 3),
                        plated=True,
                    )
                )
            continue

        # Very large outer rectangle spanning >70% of image is likely a board border
        if area > img_area * 0.55 and aspect < 4.0 and bw > w_px * 0.7 and bh > h_px * 0.7:
            approx = cv2.approxPolyDP(cnt, 0.01 * peri, True)
            pts = [px_to_mm(float(p[0][0]), float(p[0][1])) for p in approx]
            if len(pts) >= 3:
                pts.append(pts[0])
                outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=pts, closed=True))
            continue

        # Circular / near-square small feature -> candidate pad
        if circularity > 0.68 and aspect < 1.45 and max(bw, bh) * mm_per_px < 12.0:
            (cx, cy), radius = cv2.minEnclosingCircle(cnt)
            pt = px_to_mm(cx, cy)
            pads.append(
                PadFeature(
                    id=str(uuid.uuid4()),
                    layer_id=layer_id,
                    x=pt.x,
                    y=pt.y,
                    shape="circle" if circularity > 0.80 else "rect",
                    width=round(bw * mm_per_px, 3),
                    height=round(bh * mm_per_px, 3),
                )
            )
            continue

        # Otherwise trace contour / copper region
        eps = max(1.0, 0.005 * peri)
        approx = cv2.approxPolyDP(cnt, eps, True)
        pts = [px_to_mm(float(p[0][0]), float(p[0][1])) for p in approx]
        if len(pts) >= 3:
            pts.append(pts[0])
            # Estimate stroke width using distance transform inside bounding box
            sub_mask = mask[y : y + bh, x : x + bw]
            dist = cv2.distanceTransform(sub_mask, cv2.DIST_L2, 3)
            max_r = float(np.max(dist)) if dist.size > 0 else 1.0
            est_width = round(max(0.2, min(3.0, 2.0 * max_r * mm_per_px)), 3)

            if opts.extract_centerlines:
                # Skeletonize the component ROI for clean pen-plotting centerlines
                comp_mask = np.zeros((bh + 4, bw + 4), dtype=np.uint8)
                shifted_cnt = cnt - np.array([[[x - 2, y - 2]]])
                cv2.drawContours(comp_mask, [shifted_cnt], -1, 255, -1)
                skel = _morphological_skeleton(comp_mask, max_iters=40)
                skel_cnts, _ = cv2.findContours(skel, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
                added_skel = False
                for sc in skel_cnts:
                    if len(sc) >= 2:
                        s_approx = cv2.approxPolyDP(sc, 1.2, False)
                        s_pts = [px_to_mm(float(p[0][0] + x - 2), float(p[0][1] + y - 2)) for p in s_approx]
                        if len(s_pts) >= 2:
                            traces.append(
                                TraceSegment(
                                    id=str(uuid.uuid4()),
                                    layer_id=layer_id,
                                    points=s_pts,
                                    width=est_width,
                                )
                            )
                            added_skel = True
                if not added_skel:
                    traces.append(
                        TraceSegment(
                            id=str(uuid.uuid4()),
                            layer_id=layer_id,
                            points=pts,
                            width=0.25,
                        )
                    )
            else:
                regions.append(CopperRegion(id=str(uuid.uuid4()), layer_id=layer_id, points=pts[:-1]))

    # If no explicit board outline found, provide image bounding box warning (do NOT invent a fake outline silently)
    if not outlines:
        warnings.append(
            "No clear outer board outline detected in raster image. Add or verify board outline in PCB Editor."
        )
    warnings.append(
        "Raster image extraction is approximate and requires user verification of trace continuity, scale, and polarity."
    )

    meta = {
        "image_width_px": w_px,
        "image_height_px": h_px,
        "assumed_dpi": detected_dpi,
        "estimated_width_mm": round(w_px * mm_per_px, 2),
        "estimated_height_mm": round(h_px * mm_per_px, 2),
        "threshold_preview_b64": preview_b64,
    }
    return traces, pads, holes, regions, outlines, meta, warnings
