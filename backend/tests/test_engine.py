"""Comprehensive tests for CNC PCB Studio parsers, analysis, CAM toolpaths, and FastAPI endpoints."""
from __future__ import annotations

import io
import struct
import sys
from pathlib import Path

import fitz
import numpy as np
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import app
from app.samples.generator import generate_sample_gerber_zip, generate_sample_png, generate_sample_svg


client = TestClient(app)


def test_health_and_profiles():
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    pr = client.get("/api/machine-profiles")
    assert pr.status_code == 200
    ids = {p["id"] for p in pr.json()}
    assert "arduino-nano-teaching" in ids
    assert "arduino-nano-pen" in ids
    assert "grbl-mill-3018" in ids
    assert "esp32-fluidnc" in ids


def test_gerber_zip_upload_analysis_and_cam():
    # Create project
    proj = client.post("/api/projects", json={"name": "Test 555 PCB", "machine_profile_id": "arduino-nano-pen"}).json()
    pid = proj["id"]

    # Upload sample gerber ZIP
    zip_bytes = generate_sample_gerber_zip()
    up = client.post(
        f"/api/projects/{pid}/upload",
        files={"files": ("555_blinker.zip", zip_bytes, "application/zip")},
    )
    assert up.status_code == 200
    data = up.json()
    assert data["layer_count"] == 3
    assert data["analysis"]["has_board_outline"] is True
    assert data["analysis"]["trace_count"] > 0
    assert data["analysis"]["pad_count"] > 0
    assert data["analysis"]["hole_count"] > 0
    assert 49.0 <= data["pcb_width"] <= 51.0
    assert 35.0 <= data["pcb_height"] <= 37.0

    # Mode A: PCB Drawing (compatible with arduino-nano-pen)
    tp_draw = client.post(
        f"/api/cam/toolpath/{pid}",
        json={"mode": "pcb_drawing", "machine_profile_id": "arduino-nano-pen", "tool_type": "pen_marker", "tool_diameter": 0.4},
    )
    assert tp_draw.status_code == 200
    tp_data = tp_draw.json()
    assert tp_data["valid"] is True
    assert len(tp_data["moves"]) > 10

    # Generate & validate G-code
    gc = client.post(
        "/api/cam/gcode",
        json={"toolpath": tp_data, "config": {"mode": "pcb_drawing", "machine_profile_id": "arduino-nano-pen"}},
    )
    assert gc.status_code == 200
    gcode_str = gc.json()["gcode"]
    assert "M3 S90" in gcode_str
    assert "M30" in gcode_str

    val = client.post("/api/cam/validate-gcode", json={"gcode": gcode_str, "machine_profile_id": "arduino-nano-pen"})
    assert val.status_code == 200
    assert val.json()["valid"] is True

    # Mode B: Isolation routing on pen plotter must fail validation safely
    tp_iso_fail = client.post(
        f"/api/cam/toolpath/{pid}",
        json={"mode": "isolation_routing", "machine_profile_id": "arduino-nano-pen", "tool_type": "pen_marker", "tool_diameter": 0.2},
    )
    assert tp_iso_fail.status_code == 200
    assert tp_iso_fail.json()["valid"] is False
    assert len(tp_iso_fail.json()["errors"]) > 0

    # Mode B on GRBL 3018 succeeds
    tp_iso_ok = client.post(
        f"/api/cam/toolpath/{pid}",
        json={"mode": "isolation_routing", "machine_profile_id": "grbl-mill-3018", "tool_type": "v_bit_30", "tool_diameter": 0.2, "passes": 2},
    )
    assert tp_iso_ok.status_code == 200
    assert tp_iso_ok.json()["valid"] is True

    # Mode C: Drilling on GRBL
    tp_drill = client.post(
        f"/api/cam/toolpath/{pid}",
        json={"mode": "pcb_drilling", "machine_profile_id": "grbl-mill-3018", "tool_type": "drill_bit", "tool_diameter": 0.8},
    )
    assert tp_drill.status_code == 200
    assert tp_drill.json()["valid"] is True

    # Mode D: Board Outline
    tp_out = client.post(
        f"/api/cam/toolpath/{pid}",
        json={"mode": "board_outline", "machine_profile_id": "arduino-nano-pen", "tool_type": "pen_marker", "tool_diameter": 0.4},
    )
    assert tp_out.status_code == 200
    assert tp_out.json()["valid"] is True

    client.delete(f"/api/projects/{pid}")


def test_nano_firmware_protocol_and_pins():
    ino_path = Path(__file__).resolve().parent.parent.parent / "firmware" / "cnc_pcb_nano" / "cnc_pcb_nano.ino"
    ino = ino_path.read_text(encoding="utf-8")
    # Verify preserved hardware pins
    assert "X_PINS[4] = {2, 3, 4, 5}" in ino
    assert "Y_PINS[4] = {6, 7, 8, 10}" in ino
    assert "SERVO_PIN = 9" in ino
    # Verify required protocol commands & OK/ERROR responses
    for required in [
        '"JOG"', '"HOME"', '"STOP"', '"PENUP"', '"PENDOWN"', '"STATUS"',
        '"SET_STEPS"', '"SET_SPEED"', '"SET_ACCEL"',
        'OK JOGGED', 'OK PENUP', 'OK PENDOWN', 'OK ESTOP', 'OK STATUS',
        'ERROR ', 'HOMED_SOFT_ORIGIN',
    ]:
        assert required in ino, f"Missing {required} in cnc_pcb_nano.ino"



def test_svg_png_pdf_dxf_stl_parsers():
    proj = client.post("/api/projects", json={"name": "Multi-format Test"}).json()
    pid = proj["id"]

    # SVG
    r_svg = client.post(f"/api/projects/{pid}/upload", files={"files": ("layout.svg", generate_sample_svg(), "image/svg+xml")})
    assert r_svg.status_code == 200
    assert r_svg.json()["analysis"]["trace_count"] > 0

    # PNG
    r_png = client.post(f"/api/projects/{pid}/upload", files={"files": ("etch.png", generate_sample_png(), "image/png")})
    assert r_png.status_code == 200

    # PDF vector
    doc = fitz.open()
    page = doc.new_page(width=200, height=150)
    page.draw_line((20, 20), (140, 20), width=1.5)
    page.draw_line((140, 20), (140, 100), width=1.5)
    pdf_bytes = doc.tobytes()
    doc.close()
    r_pdf = client.post(f"/api/projects/{pid}/upload", files={"files": ("pcb.pdf", pdf_bytes, "application/pdf")})
    assert r_pdf.status_code == 200

    # DXF
    dxf_txt = "0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nOUTLINE\n10\n0\n20\n0\n11\n40\n21\n0\n0\nENDSEC\n0\nEOF\n"
    r_dxf = client.post(f"/api/projects/{pid}/upload", files={"files": ("board.dxf", dxf_txt.encode(), "application/dxf")})
    assert r_dxf.status_code == 200

    # ASCII STL (simple 2-triangle square top plate)
    stl_txt = """solid plate
facet normal 0 0 1
  outer loop
    vertex 0 0 2
    vertex 30 0 2
    vertex 30 20 2
  endloop
endfacet
facet normal 0 0 1
  outer loop
    vertex 0 0 2
    vertex 30 20 2
    vertex 0 20 2
  endloop
endfacet
endsolid plate
"""
    r_stl = client.post(f"/api/projects/{pid}/upload", files={"files": ("enclosure.stl", stl_txt.encode(), "model/stl")})
    assert r_stl.status_code == 200
    assert "stl" in r_stl.json()["analysis"]["source_formats"]

    client.delete(f"/api/projects/{pid}")


def test_nano_firmware_protocol_and_pins():
    ino_path = Path(__file__).resolve().parent.parent.parent / "firmware" / "cnc_pcb_nano" / "cnc_pcb_nano.ino"
    ino = ino_path.read_text(encoding="utf-8")
    # Verify preserved hardware pins
    assert "X_PINS[4] = {2, 3, 4, 5}" in ino
    assert "Y_PINS[4] = {6, 7, 8, 10}" in ino
    assert "SERVO_PIN = 9" in ino
    # Verify required protocol commands & OK/ERROR responses
    for required in [
        '"JOG"', '"HOME"', '"STOP"', '"PENUP"', '"PENDOWN"', '"STATUS"',
        '"SET_STEPS"', '"SET_SPEED"', '"SET_ACCEL"',
        'OK JOGGED', 'OK PENUP', 'OK PENDOWN', 'OK ESTOP', 'OK STATUS',
        'ERROR ', 'HOMED_SOFT_ORIGIN',
    ]:
        assert required in ino, f"Missing {required} in cnc_pcb_nano.ino"

