"""Machine-specific G-code generator, postprocessor, and safety validator."""
from __future__ import annotations

import re
from typing import Any, Dict, List

from ..models import GCodeRequest, GCodeResult


def generate_gcode(req: GCodeRequest, machine_profile: Dict[str, Any]) -> GCodeResult:
    """Post-process a ToolpathResult into G-code tailored for the selected machine profile."""
    tp = req.toolpath
    cfg = req.config
    controller = str(machine_profile.get("controller", "arduino_nano_custom"))
    z_mode = cfg.z_control_mode or str(machine_profile.get("z_control_mode", "servo"))
    servo_up = cfg.servo_up_angle or int(machine_profile.get("servo_pen_up_angle", 90))
    servo_down = cfg.servo_down_angle or int(machine_profile.get("servo_pen_down_angle", 30))

    warnings = list(tp.warnings)
    errors = list(tp.errors)

    unit_scale = 1.0 if req.units == "mm" else (1.0 / 25.4)
    unit_cmd = "G21 ; Units: millimeters" if req.units == "mm" else "G20 ; Units: inches"
    pos_cmd = "G90 ; Absolute positioning" if req.positioning == "absolute" else "G91 ; Relative positioning"

    lines: List[str] = [
        "; ============================================",
        "; CNC PCB STUDIO - Generated Manufacturing G-Code",
        f"; Profile: {machine_profile.get('name', cfg.machine_profile_id)} ({controller})",
        f"; Mode: {cfg.mode} | Tool: {cfg.tool_type} ({cfg.tool_diameter} mm)",
        f"; Z Strategy: {z_mode}",
        "; ============================================",
        unit_cmd,
        pos_cmd,
    ]

    if controller == "arduino_nano_custom":
        lines.append("; NOTE: Custom Arduino Nano serial protocol supported via HAL translation")

    # Initial pen/spindle safe state
    if z_mode == "servo":
        lines.append(f"M3 S{servo_up} ; Pen UP (servo {servo_up} deg)")
    elif z_mode == "spindle_pwm":
        lines.append(f"M5 ; Spindle/Laser OFF")
        lines.append(f"G0 Z{cfg.safe_z * unit_scale:.3f}")
    else:
        lines.append(f"G0 Z{cfg.safe_z * unit_scale:.3f} ; Safe Z height")
        if machine_profile.get("supports_spindle"):
            lines.append("M3 S10000 ; Start spindle")

    last_tool_down: bool | None = None
    last_x = 0.0
    last_y = 0.0

    for mv in tp.moves:
        mx = mv.x * unit_scale
        my = mv.y * unit_scale
        mz = mv.z * unit_scale
        feed = mv.feed * unit_scale

        if req.positioning == "relative":
            dx = mx - last_x
            dy = my - last_y
            out_x, out_y = dx, dy
        else:
            out_x, out_y = mx, my

        # Tool state transition
        if mv.tool_down != last_tool_down:
            if mv.tool_down:
                if z_mode == "servo":
                    lines.append(f"M3 S{servo_down} ; Pen DOWN (servo {servo_down} deg)")
                    lines.append("G4 P0.12 ; Dwell for servo settle")
                elif z_mode == "spindle_pwm":
                    lines.append("M3 S255 ; Tool engage")
                else:
                    lines.append(f"G1 Z{mz:.3f} F{min(feed, 300.0):.1f}")
            else:
                if z_mode == "servo":
                    lines.append(f"M3 S{servo_up} ; Pen UP (servo {servo_up} deg)")
                    lines.append("G4 P0.10 ; Dwell for servo lift")
                elif z_mode == "spindle_pwm":
                    lines.append("M5 ; Tool disengage")
                else:
                    lines.append(f"G0 Z{mz:.3f}")
            last_tool_down = mv.tool_down

        # XY movement
        if abs(mx - last_x) > 1e-4 or abs(my - last_y) > 1e-4:
            if mv.tool_down:
                lines.append(f"G1 X{out_x:.3f} Y{out_y:.3f} F{feed:.1f}")
            else:
                lines.append(f"G0 X{out_x:.3f} Y{out_y:.3f}")

        last_x, last_y = mx, my

    # End program safely
    if z_mode == "servo":
        lines.append(f"M3 S{servo_up} ; Pen UP")
    else:
        lines.append(f"G0 Z{cfg.safe_z * unit_scale:.3f}")
        if machine_profile.get("supports_spindle"):
            lines.append("M5 ; Spindle OFF")

    if req.positioning == "absolute":
        lines.append("G0 X0.000 Y0.000 ; Return to PCB origin")
    lines.append("M30 ; Program end")

    gcode_str = "\n".join(lines)
    return GCodeResult(
        gcode=gcode_str,
        line_count=len(lines),
        estimated_duration_sec=tp.estimated_duration_sec,
        profile_id=cfg.machine_profile_id,
        warnings=warnings,
        errors=errors,
        valid=(len(errors) == 0),
    )


def validate_gcode(gcode: str, machine_profile: Dict[str, Any]) -> Dict[str, Any]:
    """Validate G-code syntax, bounds, speeds, and controller compatibility."""
    errors: List[Dict[str, Any]] = []
    warnings: List[Dict[str, Any]] = []

    work_x = float(machine_profile.get("work_area_x", 150.0))
    work_y = float(machine_profile.get("work_area_y", 150.0))
    max_feed = float(machine_profile.get("max_feed_rate", 2000.0))
    supports_arcs = bool(machine_profile.get("supports_arcs", False))

    abs_mode = True
    unit_scale = 1.0
    cx = cy = cz = 0.0
    move_count = 0

    for lineno, raw in enumerate(gcode.splitlines(), start=1):
        line = raw.split(";", 1)[0].strip()
        if not line:
            continue
        upper = line.upper()

        if "G20" in upper:
            unit_scale = 25.4
        elif "G21" in upper:
            unit_scale = 1.0
        elif "G90" in upper:
            abs_mode = True
        elif "G91" in upper:
            abs_mode = False

        if ("G2 " in upper or "G02" in upper or "G3 " in upper or "G03" in upper) and not supports_arcs:
            warnings.append({"line": lineno, "message": "Arc command G2/G3 may not be supported by this controller profile."})

        # Check unrecognized commands
        if not re.match(r"^([GMFSTXYZIJPR]\s*[+-]?[\d.]*\s*)+$", upper):
            errors.append({"line": lineno, "message": f"Invalid or unsupported G-code syntax: '{line}'"})
            continue

        xm = re.search(r"X([+-]?[\d.]+)", upper)
        ym = re.search(r"Y([+-]?[\d.]+)", upper)
        zm = re.search(r"Z([+-]?[\d.]+)", upper)
        fm = re.search(r"F([+-]?[\d.]+)", upper)

        if xm:
            val = float(xm.group(1)) * unit_scale
            cx = val if abs_mode else cx + val
            move_count += 1
        if ym:
            val = float(ym.group(1)) * unit_scale
            cy = val if abs_mode else cy + val
            move_count += 1
        if zm:
            val = float(zm.group(1)) * unit_scale
            cz = val if abs_mode else cz + val
        if fm:
            fval = float(fm.group(1)) * unit_scale
            if fval > max_feed * 1.5:
                warnings.append({"line": lineno, "message": f"Feed rate F{fval:.0f} exceeds machine limit ({max_feed:.0f})."})

        if cx < -0.5 or cx > work_x + 0.5 or cy < -0.5 or cy > work_y + 0.5:
            errors.append({
                "line": lineno,
                "message": f"Coordinate ({cx:.2f}, {cy:.2f}) mm outside workspace (0..{work_x:.0f} x 0..{work_y:.0f} mm).",
            })

    return {
        "valid": len(errors) == 0 and move_count > 0,
        "move_count": move_count,
        "errors": errors,
        "warnings": warnings,
    }
