"""Excellon drill file (.drl / .xln) parser."""
from __future__ import annotations

import re
import uuid
from typing import Dict, List, Tuple

from ..models import HoleFeature


def _parse_excellon_coord(raw: str, unit_scale: float, decimal_digits: int, zero_omit: str) -> float:
    sign = 1.0
    if raw.startswith("-"):
        sign = -1.0
        raw = raw[1:]
    elif raw.startswith("+"):
        raw = raw[1:]

    if "." in raw:
        return sign * float(raw) * unit_scale

    if zero_omit == "TZ":
        # Leading zeros kept, trailing zeros omitted -> pad right to 6 digits (3.3 mm or 2.4 in)
        total = 6
        raw = raw.ljust(total, "0")
    else:
        total = 6
        raw = raw.zfill(total)

    val = int(raw) / (10 ** decimal_digits)
    return sign * val * unit_scale


def parse_excellon(content: str, layer_id: str) -> Tuple[List[HoleFeature], List[str]]:
    """Parse Excellon drill file into HoleFeature objects in millimeters."""
    holes: List[HoleFeature] = []
    warnings: List[str] = []

    tools: Dict[int, float] = {}
    current_tool_diam = 0.8
    unit_scale = 1.0  # default assume metric if METRIC seen, else check
    decimal_digits = 3
    zero_omit = "LZ"
    cur_x = 0.0
    cur_y = 0.0
    in_header = False

    lines = content.splitlines()
    # Pre-scan for units
    joined_upper = content[:2000].upper()
    if "INCH" in joined_upper:
        unit_scale = 25.4
        decimal_digits = 4
    elif "METRIC" in joined_upper:
        unit_scale = 1.0
        decimal_digits = 3

    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith(";"):
            # Check KiCad/Altium format hint comments like ;FORMAT={3:3/ absolute / metric / decimal}
            if "INCH" in line.upper():
                unit_scale = 25.4
                decimal_digits = 4
            elif "METRIC" in line.upper():
                unit_scale = 1.0
                decimal_digits = 3
            continue

        upper = line.upper()
        if upper == "M48":
            in_header = True
            continue
        if upper in ("%", "M95"):
            in_header = False
            continue
        if upper in ("M30", "M00"):
            break

        if upper.startswith("METRIC"):
            unit_scale = 1.0
            decimal_digits = 3
            if "TZ" in upper:
                zero_omit = "TZ"
            elif "LZ" in upper:
                zero_omit = "LZ"
            continue
        if upper.startswith("INCH"):
            unit_scale = 25.4
            decimal_digits = 4
            if "TZ" in upper:
                zero_omit = "TZ"
            elif "LZ" in upper:
                zero_omit = "LZ"
            continue
        if upper.startswith("FMAT") or upper.startswith("ICI") or upper.startswith("G90"):
            continue

        # Tool definition: T01C0.800 or T1F00S00C0.0315
        tm_def = re.match(r"T(\d+)(?:[^C]*)C([\d.]+)", upper)
        if tm_def:
            tnum = int(tm_def.group(1))
            diam = float(tm_def.group(2)) * unit_scale
            tools[tnum] = round(diam, 4)
            continue

        if in_header:
            continue

        # Tool selection: T01
        tm_sel = re.match(r"^T(\d+)$", upper)
        if tm_sel:
            tnum = int(tm_sel.group(1))
            if tnum == 0:
                continue
            if tnum in tools:
                current_tool_diam = tools[tnum]
            else:
                warnings.append(f"Drill tool T{tnum} selected without diameter definition; defaulting to 0.8 mm.")
                current_tool_diam = 0.8
            continue

        # Drill coordinate line: X12345Y67890 or X12.5Y8.0
        xm = re.search(r"X([+-]?[\d.]+)", upper)
        ym = re.search(r"Y([+-]?[\d.]+)", upper)
        if xm or ym:
            if xm:
                cur_x = _parse_excellon_coord(xm.group(1), unit_scale, decimal_digits, zero_omit)
            if ym:
                cur_y = _parse_excellon_coord(ym.group(1), unit_scale, decimal_digits, zero_omit)
            holes.append(
                HoleFeature(
                    id=str(uuid.uuid4()),
                    layer_id=layer_id,
                    x=round(cur_x, 4),
                    y=round(cur_y, 4),
                    diameter=round(max(current_tool_diam, 0.2), 4),
                    plated=True,
                )
            )

    if not holes:
        warnings.append("No drill coordinates extracted from Excellon file.")

    return holes, warnings
