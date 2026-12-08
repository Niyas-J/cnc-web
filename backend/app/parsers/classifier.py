"""File format detection, integrity hashing, MIME validation, ZIP extraction, and PCB layer classification."""
from __future__ import annotations

import hashlib
import mimetypes
import re
import uuid
import zipfile
from pathlib import Path
from typing import List, Tuple

from ..models import FileClassification, LayerRole, SourceFormat

LAYER_COLORS: dict[LayerRole, str] = {
    "top_copper": "#059669",       # Emerald green
    "bottom_copper": "#2563EB",    # Cobalt blue
    "top_soldermask": "#10B981",
    "bottom_soldermask": "#3B82F6",
    "top_silkscreen": "#64748B",   # Slate grey
    "bottom_silkscreen": "#94A3B8",
    "board_outline": "#D97706",    # Amber
    "drill": "#DC2626",            # Red
    "vector_art": "#0D9488",       # Teal
    "image_trace": "#059669",
    "stl_projection": "#4F46E5",   # Indigo
    "unknown": "#475569",
}

GERBER_EXTS = {
    ".gbr", ".ger", ".gtl", ".gbl", ".gto", ".gbo", ".gts", ".gbs",
    ".gm1", ".gm2", ".gm3", ".gko", ".gd1", ".gg1", ".gp1", ".gp2",
}
EXCELLON_EXTS = {".drl", ".xln", ".exc"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".bmp", ".webp"}


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def detect_format_from_content(file_name: str, data: bytes) -> Tuple[SourceFormat, str, List[str]]:
    """Inspect magic bytes, text signatures, and extension to determine true file format."""
    ext = Path(file_name).suffix.lower()
    mime, _ = mimetypes.guess_type(file_name)
    mime = mime or "application/octet-stream"
    notes: List[str] = []

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png", "image/png", notes
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg", "image/jpeg", notes
    if data.startswith(b"%PDF-"):
        return "pdf", "application/pdf", notes
    if data.startswith(b"PK\x03\x04"):
        return "zip", "application/zip", notes

    # Binary STL heuristic: 80-byte header + 4-byte uint32 triangle count -> len == 84 + 50*N
    if ext == ".stl" and len(data) >= 84:
        import struct
        tri_count = struct.unpack("<I", data[80:84])[0]
        if len(data) == 84 + tri_count * 50:
            return "stl", "model/stl", ["Binary STL mesh detected"]

    # Text-based formats
    sample = data[:8192].decode("utf-8", errors="ignore")
    sample_upper = sample.upper()

    if "<SVG" in sample_upper or (ext == ".svg" and "<" in sample):
        return "svg", "image/svg+xml", notes

    if ext == ".stl" or (sample_upper.lstrip().startswith("SOLID ") and "FACET NORMAL" in sample_upper):
        return "stl", "model/stl", ["ASCII STL mesh detected"]

    if ext == ".dxf" or ("SECTION" in sample_upper and ("ENTITIES" in sample_upper or "HEADER" in sample_upper)):
        return "dxf", "application/dxf", notes

    # Excellon drill check
    if ext in EXCELLON_EXTS or (
        "M48" in sample_upper and ("METRIC" in sample_upper or "INCH" in sample_upper or re.search(r"T\d+C[\d.]+", sample_upper))
    ):
        return "excellon", "text/x-excellon", notes

    # Gerber RS-274X check
    if ext in GERBER_EXTS or (
        ("%FS" in sample_upper or "%MO" in sample_upper or "%AD" in sample_upper)
        and ("*" in sample)
    ) or (re.search(r"G0?[1234]|D0?[123]\*|M02\*", sample_upper) and ext in {".txt", ".pho", ".art", ""}):
        return "gerber", "application/x-gerber", notes

    # Fallback by extension
    if ext == ".png":
        return "png", "image/png", notes
    if ext in {".jpg", ".jpeg"}:
        return "jpg", "image/jpeg", notes
    if ext == ".pdf":
        return "pdf", "application/pdf", notes
    if ext == ".zip":
        return "zip", "application/zip", notes

    notes.append("Could not confidently match file signature to a known PCB/CAD format.")
    return "unknown", mime, notes


def classify_pcb_role(file_name: str, fmt: SourceFormat, content_preview: str = "") -> Tuple[LayerRole, float]:
    """Classify the PCB layer role based on filename conventions and file header."""
    name = file_name.lower()
    ext = Path(file_name).suffix.lower()

    if fmt == "excellon" or ext in EXCELLON_EXTS:
        return "drill", 0.98
    if fmt in {"png", "jpg"}:
        return "image_trace", 0.65
    if fmt == "stl":
        return "stl_projection", 0.60
    if fmt in {"svg", "dxf", "pdf"}:
        if any(k in name for k in ("outline", "edge", "cut", "border", "profile")):
            return "board_outline", 0.85
        if any(k in name for k in ("drill", "hole")):
            return "drill", 0.80
        return "vector_art", 0.78

    if fmt == "gerber":
        # Check Gerber X2 attributes in header if present
        if "%TF.FILEFUNCTION,COPPER,L1,TOP" in content_preview.upper():
            return "top_copper", 0.99
        if "%TF.FILEFUNCTION,COPPER" in content_preview.upper() and "BOT" in content_preview.upper():
            return "bottom_copper", 0.99
        if "%TF.FILEFUNCTION,PROFILE" in content_preview.upper():
            return "board_outline", 0.99
        if "%TF.FILEFUNCTION,SOLDERMASK,TOP" in content_preview.upper():
            return "top_soldermask", 0.99
        if "%TF.FILEFUNCTION,SOLDERMASK,BOT" in content_preview.upper():
            return "bottom_soldermask", 0.99
        if "%TF.FILEFUNCTION,LEGEND,TOP" in content_preview.upper():
            return "top_silkscreen", 0.99
        if "%TF.FILEFUNCTION,LEGEND,BOT" in content_preview.upper():
            return "bottom_silkscreen", 0.99

        # Standard extensions
        ext_map: dict[str, LayerRole] = {
            ".gtl": "top_copper",
            ".gbl": "bottom_copper",
            ".gts": "top_soldermask",
            ".gbs": "bottom_soldermask",
            ".gto": "top_silkscreen",
            ".gbo": "bottom_silkscreen",
            ".gko": "board_outline",
            ".gm1": "board_outline",
        }
        if ext in ext_map:
            return ext_map[ext], 0.96

        # Filename keyword heuristics (KiCad, Altium, Eagle, EasyEDA)
        if any(k in name for k in ("edge_cuts", "edge.cuts", "outline", "boardoutline", "profile", "ko", "dim", "mechanical")):
            return "board_outline", 0.94
        if any(k in name for k in ("f_cu", "f.cu", "top_copper", "topcopper", "toplayer", "cmp", "top.gbr", "-top.")):
            return "top_copper", 0.94
        if any(k in name for k in ("b_cu", "b.cu", "bottom_copper", "bottomcopper", "bottomlayer", "sol", "bot.gbr", "-bot.")):
            return "bottom_copper", 0.94
        if any(k in name for k in ("f_mask", "f.mask", "top_mask", "topmask", "soldermask_top")):
            return "top_soldermask", 0.92
        if any(k in name for k in ("b_mask", "b.mask", "bottom_mask", "bottommask", "soldermask_bot")):
            return "bottom_soldermask", 0.92
        if any(k in name for k in ("f_silks", "f.silks", "top_silk", "topsilk", "silkscreen_top", "plc")):
            return "top_silkscreen", 0.92
        if any(k in name for k in ("b_silks", "b.silks", "bottom_silk", "bottomsilk", "silkscreen_bot", "pls")):
            return "bottom_silkscreen", 0.92
        if "drill" in name or "pth" in name:
            return "drill", 0.85
        if "top" in name:
            return "top_copper", 0.72
        if "bot" in name:
            return "bottom_copper", 0.72

        return "top_copper", 0.55

    return "unknown", 0.25


def classify_bytes(file_name: str, data: bytes) -> FileClassification:
    fmt, mime, notes = detect_format_from_content(file_name, data)
    preview = data[:4096].decode("utf-8", errors="ignore")
    role, conf = classify_pcb_role(file_name, fmt, preview)
    return FileClassification(
        file_id=str(uuid.uuid4()),
        file_name=file_name,
        extension=Path(file_name).suffix.lower(),
        mime_type=mime,
        size_bytes=len(data),
        sha256=compute_sha256(data),
        detected_format=fmt,
        suggested_role=role,
        confidence=conf,
        status="classified" if fmt != "unknown" else "warning",
        notes=notes,
    )


def extract_zip_safe(zip_path: Path, dest_dir: Path) -> List[Path]:
    """Safely extract files from a Gerber/PCB ZIP archive, guarding against path traversal."""
    extracted: List[Path] = []
    dest_resolved = dest_dir.resolve()
    with zipfile.ZipFile(zip_path, "r") as zf:
        for member in zf.infolist():
            if member.is_dir():
                continue
            member_name = Path(member.filename).name
            if not member_name or member_name.startswith(".") or member_name.startswith("__"):
                continue
            target_path = (dest_dir / member_name).resolve()
            if not str(target_path).startswith(str(dest_resolved)):
                continue
            # Avoid overwriting duplicate filenames inside nested dirs
            if target_path.exists():
                target_path = dest_dir / f"{uuid.uuid4().hex[:6]}_{member_name}"
            with zf.open(member) as src, open(target_path, "wb") as dst:
                dst.write(src.read())
            extracted.append(target_path)
    return extracted
