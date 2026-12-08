"""Built-in sample PCB datasets (Gerber + Excellon ZIP, SVG, PNG) for instant onboarding and testing."""
from __future__ import annotations

import io
import zipfile
from typing import Dict

from PIL import Image, ImageDraw


def generate_sample_gerber_zip() -> bytes:
    """Create a realistic 50x36 mm 555-Timer LED Blinker PCB Gerber + Excellon ZIP archive."""
    # Note: FSLAX34Y34 means 3 integer digits + 4 decimal digits -> 1.0000 mm = 10000
    top_copper = "\n".join([
        "G04 CNC PCB Studio Sample - 555 Timer Blinker Top Copper*",
        "%FSLAX34Y34*%",
        "%MOMM*%",
        "%LPD*%",
        "%ADD10C,0.4000*%",
        "%ADD11C,1.8000*%",
        "%ADD12R,2.0000X1.8000*%",
        "%ADD13C,1.6000*%",
        "G01*",
        # DIP-8 555 IC pads (pins 1-4 bottom row at y=15mm, 5-8 top row at y=22.62mm)
        "D12*", "X0180000Y0150000D03*",
        "D11*", "X0205400Y0150000D03*", "X0230800Y0150000D03*", "X0256200Y0150000D03*",
        "X0256200Y0226200D03*", "X0230800Y0226200D03*", "X0205400Y0226200D03*", "X0180000Y0226200D03*",
        # Power header J1 (2 pins)
        "D12*", "X0060000Y0280000D03*",
        "D11*", "X0060000Y0254600D03*",
        # Timing resistors R1, R2 and Capacitor C1
        "D13*", "X0110000Y0280000D03*", "X0110000Y0200000D03*",
        "X0140000Y0200000D03*", "X0140000Y0120000D03*",
        "X0320000Y0226200D03*", "X0320000Y0150000D03*",
        # Output LED D1 + R3
        "X0380000Y0226200D03*", "X0420000Y0226200D03*",
        "X0420000Y0150000D03*", "X0380000Y0150000D03*",
        # Traces (0.4 mm)
        "D10*",
        # VCC rail
        "X0060000Y0280000D02*", "X0110000Y0280000D01*", "X0180000Y0280000D01*", "X0180000Y0226200D01*",
        "X0230800Y0226200D02*", "X0230800Y0260000D01*", "X0180000Y0260000D01*",
        # GND rail
        "X0060000Y0254600D02*", "X0060000Y0080000D01*", "X0180000Y0080000D01*", "X0180000Y0150000D01*",
        "X0180000Y0080000D02*", "X0380000Y0080000D01*", "X0380000Y0150000D01*",
        # Timing network
        "X0110000Y0200000D02*", "X0140000Y0200000D01*", "X0205400Y0226200D01*",
        "X0140000Y0120000D02*", "X0205400Y0150000D01*", "X0256200Y0150000D01*",
        "X0256200Y0150000D02*", "X0320000Y0150000D01*",
        # Output drive
        "X0230800Y0150000D02*", "X0230800Y0110000D01*", "X0350000Y0110000D01*", "X0350000Y0226200D01*", "X0380000Y0226200D01*",
        "X0420000Y0226200D02*", "X0420000Y0150000D01*",
        "M02*",
    ])

    board_outline = "\n".join([
        "G04 Board Outline 50x36 mm*",
        "%FSLAX34Y34*%",
        "%MOMM*%",
        "%ADD10C,0.1000*%",
        "G01*",
        "D10*",
        "X0000000Y0000000D02*",
        "X0500000Y0000000D01*",
        "X0500000Y0360000D01*",
        "X0000000Y0360000D01*",
        "X0000000Y0000000D01*",
        "M02*",
    ])

    drill_file = "\n".join([
        "M48",
        "METRIC,LZ",
        "T01C0.800",
        "T02C1.000",
        "T03C3.200",
        "%",
        "T01",
        "X018000Y015000", "X020540Y015000", "X023080Y015000", "X025620Y015000",
        "X025620Y022620", "X023080Y022620", "X020540Y022620", "X018000Y022620",
        "X011000Y028000", "X011000Y020000", "X014000Y020000", "X014000Y012000",
        "X032000Y022620", "X032000Y015000", "X038000Y022620", "X042000Y022620",
        "X042000Y015000", "X038000Y015000",
        "T02",
        "X006000Y028000", "X006000Y025460",
        "T03",
        "X003000Y003000", "X047000Y003000", "X047000Y033000", "X003000Y033000",
        "M30",
    ])

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("555_blinker-F_Cu.gtl", top_copper)
        zf.writestr("555_blinker-Edge_Cuts.gko", board_outline)
        zf.writestr("555_blinker-PTH.drl", drill_file)
    return buf.getvalue()


def generate_sample_svg() -> bytes:
    """Create a 60x45 mm SVG breakout board layout."""
    svg = """<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="45mm" viewBox="0 0 60 45">
  <rect x="0.5" y="0.5" width="59" height="44" fill="none" stroke="#000" stroke-width="0.3" />
  <path d="M 8 10 L 20 10 L 25 15 L 25 28" fill="none" stroke="#000" stroke-width="0.6" />
  <path d="M 8 15 L 18 15 L 22 19 L 22 28" fill="none" stroke="#000" stroke-width="0.6" />
  <path d="M 35 12 L 48 12 L 52 16 L 52 32" fill="none" stroke="#000" stroke-width="0.6" />
  <path d="M 35 28 L 45 28 L 45 36 L 12 36 L 12 24" fill="none" stroke="#000" stroke-width="0.6" />
  <circle cx="8" cy="10" r="1.2" fill="#000" />
  <circle cx="8" cy="15" r="1.2" fill="#000" />
  <circle cx="25" cy="28" r="1.1" fill="#000" />
  <circle cx="22" cy="28" r="1.1" fill="#000" />
  <circle cx="35" cy="12" r="1.1" fill="#000" />
  <circle cx="35" cy="28" r="1.1" fill="#000" />
  <circle cx="52" cy="32" r="1.4" fill="#000" />
  <circle cx="12" cy="24" r="1.4" fill="#000" />
</svg>"""
    return svg.encode("utf-8")


def generate_sample_png() -> bytes:
    """Create a clean high-contrast 600x450 PNG PCB layout for raster extraction testing."""
    img = Image.new("RGB", (600, 450), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.rectangle([(15, 15), (585, 435)], outline=(0, 0, 0), width=4)
    lines = [
        [(80, 100), (220, 100), (280, 160), (280, 300)],
        [(80, 180), (190, 180), (230, 220), (230, 300)],
        [(340, 150), (480, 150), (510, 180), (510, 340)],
    ]
    for poly in lines:
        draw.line(poly, fill=(0, 0, 0), width=7)
    pads = [(80, 100), (80, 180), (280, 300), (230, 300), (340, 150), (510, 340)]
    for px, py in pads:
        draw.ellipse([(px - 18, py - 18), (px + 18, py + 18)], fill=(0, 0, 0))
        draw.ellipse([(px - 6, py - 6), (px + 6, py + 6)], fill=(255, 255, 255))

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


SAMPLES: Dict[str, tuple[str, callable]] = {
    "555_blinker_gerber": ("555_timer_blinker_gerber.zip", generate_sample_gerber_zip),
    "breakout_svg": ("motor_breakout_layout.svg", generate_sample_svg),
    "etch_test_png": ("pcb_etch_test_300dpi.png", generate_sample_png),
}
