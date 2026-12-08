"""CNC PCB Studio - FastAPI Backend Server."""
from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any, Dict, List

from contextlib import asynccontextmanager
from fastapi import FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles

from . import database as db
from .analysis.analyzer import analyze_pcb, compute_geometry_bounds, normalize_to_origin
from .cam.gcode import generate_gcode, validate_gcode
from .cam.toolpath import generate_toolpath
from .config import BASE_DIR, MAX_UPLOAD_SIZE_BYTES, PROJECTS_DIR, SUPPORTED_EXTENSIONS
from .models import (
    FileClassification,
    GCodeRequest,
    ImageExtractionOptions,
    LayerRole,
    PCBGeometry,
    PCBLayer,
    PDFExtractionOptions,
    ProjectCreate,
    ProjectUpdate,
    STLExtractionOptions,
    ToolpathConfig,
)
from .parsers.classifier import LAYER_COLORS, classify_bytes, extract_zip_safe
from .parsers.dxf_parser import parse_dxf
from .parsers.excellon_parser import parse_excellon
from .parsers.gerber_parser import parse_gerber
from .parsers.image_parser import parse_raster_image
from .parsers.pdf_parser import parse_pdf
from .parsers.stl_parser import parse_stl
from .parsers.svg_parser import parse_svg
from .samples.generator import SAMPLES

@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    yield


db.init_db()
app = FastAPI(title="CNC PCB Studio API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- WebSocket Real-time Monitor ----------
class ConnectionManager:
    def __init__(self) -> None:
        self.active: List[WebSocket] = []

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket) -> None:
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        dead: List[WebSocket] = []
        for ws in self.active:
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for d in dead:
            self.disconnect(d)


ws_manager = ConnectionManager()


@app.websocket("/ws/monitor")
async def websocket_monitor(ws: WebSocket) -> None:
    await ws_manager.connect(ws)
    try:
        while True:
            data = await ws.receive_text()
            # Echo telemetry / heartbeat to other connected monitors
            try:
                payload = json.loads(data)
                await ws_manager.broadcast(payload)
            except Exception:
                await ws.send_json({"type": "pong", "raw": data})
    except WebSocketDisconnect:
        ws_manager.disconnect(ws)


# ---------- Health & Stats ----------
@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {"status": "ok", "service": "CNC PCB Studio Backend"}


@app.get("/api/history")
def api_history(limit: int = 50) -> List[Dict[str, Any]]:
    return db.get_history(limit=limit)


@app.get("/api/machine-profiles")
def api_list_profiles() -> List[Dict[str, Any]]:
    return db.list_machine_profiles()


@app.post("/api/machine-profiles")
def api_save_profile(profile: Dict[str, Any]) -> Dict[str, Any]:
    return db.save_machine_profile(profile)


@app.get("/api/settings")
def api_get_settings() -> Dict[str, Any]:
    return db.get_settings()


@app.put("/api/settings")
def api_update_settings(payload: Dict[str, Any]) -> Dict[str, Any]:
    return db.update_settings(payload)


@app.get("/api/firmware/nano")
def api_download_nano_firmware() -> PlainTextResponse:
    ino_path = BASE_DIR.parent / "firmware" / "cnc_pcb_nano" / "cnc_pcb_nano.ino"
    if not ino_path.exists():
        raise HTTPException(status_code=404, detail="Firmware source file not found.")
    return PlainTextResponse(
        ino_path.read_text(encoding="utf-8"),
        headers={"Content-Disposition": 'attachment; filename="cnc_pcb_nano.ino"'},
    )


@app.get("/api/bridge/script")
def api_download_bridge_script() -> PlainTextResponse:
    bridge_path = BASE_DIR.parent / "bridge" / "nano_serial_bridge.py"
    if not bridge_path.exists():
        raise HTTPException(status_code=404, detail="Bridge script not found.")
    return PlainTextResponse(
        bridge_path.read_text(encoding="utf-8"),
        headers={"Content-Disposition": 'attachment; filename="nano_serial_bridge.py"'},
    )


# ---------- Projects CRUD ----------
@app.get("/api/projects")
def api_list_projects() -> List[Dict[str, Any]]:
    return db.list_projects()


@app.post("/api/projects")
def api_create_project(body: ProjectCreate) -> Dict[str, Any]:
    return db.create_project(body.name, body.description, body.machine_profile_id)


@app.get("/api/projects/{project_id}")
def api_get_project(project_id: str) -> Dict[str, Any]:
    proj = db.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return proj


@app.patch("/api/projects/{project_id}")
def api_update_project(project_id: str, body: ProjectUpdate) -> Dict[str, Any]:
    updates: Dict[str, Any] = {}
    if body.name is not None:
        updates["name"] = body.name
    if body.description is not None:
        updates["description"] = body.description
    if body.machine_profile_id is not None:
        updates["machine_profile_id"] = body.machine_profile_id
    if body.status is not None:
        updates["status"] = body.status
    if body.last_gcode is not None:
        updates["last_gcode"] = body.last_gcode
    if body.toolpath_config is not None:
        updates["toolpath_config"] = body.toolpath_config.model_dump()
    if body.geometry is not None:
        geom = compute_geometry_bounds(body.geometry)
        updates["geometry"] = geom.model_dump()
        updates["pcb_width"] = geom.width
        updates["pcb_height"] = geom.height
        updates["layer_count"] = len(geom.layers)
        # Re-run analysis automatically when geometry changes
        proj = db.get_project(project_id)
        files = [FileClassification(**f) for f in (proj.get("files", []) if proj else [])]
        report = analyze_pcb(geom, files)
        updates["analysis"] = report.model_dump()
        updates["confidence"] = report.confidence_level
    if body.analysis is not None:
        updates["analysis"] = body.analysis.model_dump()
        updates["confidence"] = body.analysis.confidence_level

    updated = db.update_project(project_id, updates)
    if updated is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return updated


@app.post("/api/projects/{project_id}/duplicate")
def api_duplicate_project(project_id: str) -> Dict[str, Any]:
    dup = db.duplicate_project(project_id)
    if dup is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return dup


@app.delete("/api/projects/{project_id}")
def api_delete_project(project_id: str) -> Dict[str, bool]:
    ok = db.delete_project(project_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"deleted": True}


# ---------- File Parsing Helper ----------
def _parse_single_file_into_geometry(
    file_path: Path,
    classification: FileClassification,
    geom: PCBGeometry,
    extra_warnings: List[str],
    img_opts: ImageExtractionOptions | None = None,
    pdf_opts: PDFExtractionOptions | None = None,
    stl_opts: STLExtractionOptions | None = None,
) -> None:
    data = file_path.read_bytes()
    layer_id = classification.file_id
    role = classification.suggested_role
    fmt = classification.detected_format

    # Remove any previous features belonging to this layer_id (for re-parse)
    geom.layers = [l for l in geom.layers if l.id != layer_id]
    geom.traces = [t for t in geom.traces if t.layer_id != layer_id]
    geom.pads = [p for p in geom.pads if p.layer_id != layer_id]
    geom.holes = [h for h in geom.holes if h.layer_id != layer_id]
    geom.regions = [r for r in geom.regions if r.layer_id != layer_id]
    geom.outlines = [o for o in geom.outlines if o.layer_id != layer_id]

    color = LAYER_COLORS.get(role, "#059669")

    try:
        if fmt == "gerber":
            text = data.decode("utf-8", errors="ignore")
            traces, pads, regions, outlines, warns = parse_gerber(text, layer_id, role)
            geom.traces.extend(traces)
            geom.pads.extend(pads)
            geom.regions.extend(regions)
            geom.outlines.extend(outlines)
            extra_warnings.extend(warns)
            classification.status = "parsed"

        elif fmt == "excellon":
            text = data.decode("utf-8", errors="ignore")
            holes, warns = parse_excellon(text, layer_id)
            geom.holes.extend(holes)
            extra_warnings.extend(warns)
            classification.status = "parsed"

        elif fmt in ("png", "jpg"):
            traces, pads, holes, regions, outlines, meta, warns = parse_raster_image(data, layer_id, img_opts)
            geom.traces.extend(traces)
            geom.pads.extend(pads)
            geom.holes.extend(holes)
            geom.regions.extend(regions)
            geom.outlines.extend(outlines)
            classification.metadata.update(meta)
            extra_warnings.extend(warns)
            classification.status = "warning"

        elif fmt == "pdf":
            traces, pads, holes, regions, outlines, meta, warns = parse_pdf(data, layer_id, pdf_opts)
            geom.traces.extend(traces)
            geom.pads.extend(pads)
            geom.holes.extend(holes)
            geom.regions.extend(regions)
            geom.outlines.extend(outlines)
            classification.metadata.update(meta)
            extra_warnings.extend(warns)
            classification.status = "parsed" if meta.get("extraction_mode") == "vector" else "warning"

        elif fmt == "svg":
            traces, pads, outlines, warns = parse_svg(data, layer_id, role)
            geom.traces.extend(traces)
            geom.pads.extend(pads)
            geom.outlines.extend(outlines)
            extra_warnings.extend(warns)
            classification.status = "parsed"

        elif fmt == "dxf":
            traces, pads, outlines, warns = parse_dxf(data, layer_id, role)
            geom.traces.extend(traces)
            geom.pads.extend(pads)
            geom.outlines.extend(outlines)
            extra_warnings.extend(warns)
            classification.status = "parsed"

        elif fmt == "stl":
            traces, outlines, meta, warns = parse_stl(data, layer_id, stl_opts)
            geom.traces.extend(traces)
            geom.outlines.extend(outlines)
            classification.metadata.update(meta)
            extra_warnings.extend(warns)
            classification.status = "warning"

        else:
            classification.status = "error"
            classification.notes.append("Unsupported or unrecognized file format.")
            return

        geom.layers.append(
            PCBLayer(
                id=layer_id,
                name=classification.file_name,
                file_name=classification.file_name,
                role=role,
                source_format=fmt,
                visible=True,
                color=color,
                confidence=classification.confidence,
            )
        )
    except Exception as exc:
        classification.status = "error"
        classification.notes.append(f"Parse error: {exc}")
        extra_warnings.append(f"Failed to parse {classification.file_name}: {exc}")


def _process_uploaded_bytes(project_id: str, file_items: List[tuple[str, bytes]]) -> Dict[str, Any]:
    proj = db.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="Project not found")

    upload_dir = PROJECTS_DIR / project_id / "files"
    upload_dir.mkdir(parents=True, exist_ok=True)

    existing_files = [FileClassification(**f) for f in proj.get("files", [])]
    geom = PCBGeometry(**proj["geometry"]) if proj.get("geometry") and proj["geometry"].get("layers") is not None else PCBGeometry()
    extra_warnings: List[str] = []

    for fname, data in file_items:
        if len(data) > MAX_UPLOAD_SIZE_BYTES:
            raise HTTPException(status_code=413, detail=f"File '{fname}' exceeds 100 MB limit.")
        ext = Path(fname).suffix.lower()
        if ext and ext not in SUPPORTED_EXTENSIONS:
            raise HTTPException(status_code=400, detail=f"Unsupported extension '{ext}' for file '{fname}'.")

        cls = classify_bytes(fname, data)

        if cls.detected_format == "zip":
            zip_path = upload_dir / f"{cls.file_id}_{Path(fname).name}"
            zip_path.write_bytes(data)
            extracted_paths = extract_zip_safe(zip_path, upload_dir)
            if not extracted_paths:
                extra_warnings.append(f"ZIP archive '{fname}' contained no supported files.")
            for ep in extracted_paths:
                ep_bytes = ep.read_bytes()
                ep_cls = classify_bytes(ep.name, ep_bytes)
                stored_path = upload_dir / f"{ep_cls.file_id}_{ep.name}"
                ep.rename(stored_path)
                ep_cls.metadata["stored_path"] = str(stored_path)
                _parse_single_file_into_geometry(stored_path, ep_cls, geom, extra_warnings)
                existing_files.append(ep_cls)
        else:
            stored_path = upload_dir / f"{cls.file_id}_{Path(fname).name}"
            stored_path.write_bytes(data)
            cls.metadata["stored_path"] = str(stored_path)
            _parse_single_file_into_geometry(stored_path, cls, geom, extra_warnings)
            existing_files.append(cls)

    geom = compute_geometry_bounds(geom)
    report = analyze_pcb(geom, existing_files, extra_warnings)

    updated = db.update_project(
        project_id,
        {
            "files": [f.model_dump() for f in existing_files],
            "geometry": geom.model_dump(),
            "analysis": report.model_dump(),
            "pcb_width": report.pcb_width,
            "pcb_height": report.pcb_height,
            "layer_count": report.layer_count,
            "confidence": report.confidence_level,
            "status": "analyzed",
        },
    )
    db.log_history(
        project_id,
        "Files Uploaded & Analyzed",
        "success",
        f"Processed {len(file_items)} upload(s) -> {report.layer_count} layer(s), {report.pcb_width}x{report.pcb_height} mm",
    )
    return updated  # type: ignore


@app.post("/api/projects/{project_id}/upload")
async def api_upload_files(project_id: str, files: List[UploadFile] = File(...)) -> Dict[str, Any]:
    items: List[tuple[str, bytes]] = []
    for uf in files:
        content = await uf.read()
        items.append((uf.filename or "upload.bin", content))
    return _process_uploaded_bytes(project_id, items)


@app.post("/api/projects/{project_id}/load-sample/{sample_id}")
def api_load_sample(project_id: str, sample_id: str) -> Dict[str, Any]:
    if sample_id not in SAMPLES:
        raise HTTPException(status_code=404, detail=f"Unknown sample '{sample_id}'")
    fname, gen_fn = SAMPLES[sample_id]
    data = gen_fn()
    return _process_uploaded_bytes(project_id, [(fname, data)])


# ---------- Format-Specific Re-parse Endpoints ----------
def _find_file_and_project(project_id: str, file_id: str):
    proj = db.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="Project not found")
    files = [FileClassification(**f) for f in proj.get("files", [])]
    target = next((f for f in files if f.file_id == file_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="File not found in project")
    stored = Path(target.metadata.get("stored_path", ""))
    if not stored.exists():
        raise HTTPException(status_code=404, detail="Source file missing from storage")
    return proj, files, target, stored


@app.post("/api/projects/{project_id}/files/{file_id}/reparse-image")
def api_reparse_image(project_id: str, file_id: str, opts: ImageExtractionOptions) -> Dict[str, Any]:
    proj, files, target, stored = _find_file_and_project(project_id, file_id)
    geom = PCBGeometry(**proj["geometry"])
    warns: List[str] = []
    _parse_single_file_into_geometry(stored, target, geom, warns, img_opts=opts)
    geom = compute_geometry_bounds(geom)
    report = analyze_pcb(geom, files, warns)
    return db.update_project(
        project_id,
        {
            "files": [f.model_dump() for f in files],
            "geometry": geom.model_dump(),
            "analysis": report.model_dump(),
            "pcb_width": report.pcb_width,
            "pcb_height": report.pcb_height,
            "layer_count": report.layer_count,
            "confidence": report.confidence_level,
        },
    )  # type: ignore


@app.post("/api/projects/{project_id}/files/{file_id}/reparse-pdf")
def api_reparse_pdf(project_id: str, file_id: str, opts: PDFExtractionOptions) -> Dict[str, Any]:
    proj, files, target, stored = _find_file_and_project(project_id, file_id)
    geom = PCBGeometry(**proj["geometry"])
    warns: List[str] = []
    _parse_single_file_into_geometry(stored, target, geom, warns, pdf_opts=opts)
    geom = compute_geometry_bounds(geom)
    report = analyze_pcb(geom, files, warns)
    return db.update_project(
        project_id,
        {
            "files": [f.model_dump() for f in files],
            "geometry": geom.model_dump(),
            "analysis": report.model_dump(),
            "pcb_width": report.pcb_width,
            "pcb_height": report.pcb_height,
            "layer_count": report.layer_count,
            "confidence": report.confidence_level,
        },
    )  # type: ignore


@app.post("/api/projects/{project_id}/files/{file_id}/reparse-stl")
def api_reparse_stl(project_id: str, file_id: str, opts: STLExtractionOptions) -> Dict[str, Any]:
    proj, files, target, stored = _find_file_and_project(project_id, file_id)
    geom = PCBGeometry(**proj["geometry"])
    warns: List[str] = []
    _parse_single_file_into_geometry(stored, target, geom, warns, stl_opts=opts)
    geom = compute_geometry_bounds(geom)
    report = analyze_pcb(geom, files, warns)
    return db.update_project(
        project_id,
        {
            "files": [f.model_dump() for f in files],
            "geometry": geom.model_dump(),
            "analysis": report.model_dump(),
            "pcb_width": report.pcb_width,
            "pcb_height": report.pcb_height,
            "layer_count": report.layer_count,
            "confidence": report.confidence_level,
        },
    )  # type: ignore


@app.patch("/api/projects/{project_id}/layers/{layer_id}")
def api_update_layer_role(project_id: str, layer_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Allow manual layer role reassignment (re-parses Gerber/SVG/DXF if role changed to/from board_outline)."""
    proj = db.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="Project not found")
    files = [FileClassification(**f) for f in proj.get("files", [])]
    geom = PCBGeometry(**proj["geometry"])

    new_role: LayerRole | None = payload.get("role")
    target_file = next((f for f in files if f.file_id == layer_id), None)
    warns: List[str] = []

    if new_role and target_file:
        target_file.suggested_role = new_role
        stored = Path(target_file.metadata.get("stored_path", ""))
        if stored.exists() and target_file.detected_format in ("gerber", "svg", "dxf"):
            _parse_single_file_into_geometry(stored, target_file, geom, warns)

    for layer in geom.layers:
        if layer.id == layer_id:
            if new_role:
                layer.role = new_role
            if "visible" in payload:
                layer.visible = bool(payload["visible"])
            if "color" in payload:
                layer.color = str(payload["color"])
            if "name" in payload:
                layer.name = str(payload["name"])

    geom = compute_geometry_bounds(geom)
    report = analyze_pcb(geom, files, warns)
    return db.update_project(
        project_id,
        {
            "files": [f.model_dump() for f in files],
            "geometry": geom.model_dump(),
            "analysis": report.model_dump(),
            "pcb_width": report.pcb_width,
            "pcb_height": report.pcb_height,
            "layer_count": report.layer_count,
            "confidence": report.confidence_level,
        },
    )  # type: ignore


@app.post("/api/projects/{project_id}/geometry/normalize")
def api_normalize_origin(project_id: str, margin_x: float = 0.0, margin_y: float = 0.0) -> Dict[str, Any]:
    proj = db.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="Project not found")
    geom = PCBGeometry(**proj["geometry"])
    geom = normalize_to_origin(geom, margin_x, margin_y)
    files = [FileClassification(**f) for f in proj.get("files", [])]
    report = analyze_pcb(geom, files)
    return db.update_project(
        project_id,
        {
            "geometry": geom.model_dump(),
            "analysis": report.model_dump(),
            "pcb_width": report.pcb_width,
            "pcb_height": report.pcb_height,
        },
    )  # type: ignore


# ---------- CAM Toolpath & G-Code Endpoints ----------
def _get_profile_or_404(profile_id: str) -> Dict[str, Any]:
    profiles = db.list_machine_profiles()
    prof = next((p for p in profiles if p["id"] == profile_id), None)
    if prof is None:
        raise HTTPException(status_code=404, detail=f"Machine profile '{profile_id}' not found")
    return prof


@app.post("/api/cam/toolpath/{project_id}")
def api_generate_toolpath(project_id: str, config: ToolpathConfig) -> Dict[str, Any]:
    proj = db.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="Project not found")
    geom = PCBGeometry(**proj["geometry"])
    profile = _get_profile_or_404(config.machine_profile_id)
    result = generate_toolpath(geom, config, profile)
    db.update_project(project_id, {"toolpath_config": config.model_dump()})
    db.log_history(
        project_id,
        f"Toolpath Generated ({config.mode})",
        "success" if result.valid else "warning",
        f"{len(result.moves)} moves, {result.cutting_distance_mm} mm cutting",
    )
    return result.model_dump()


@app.post("/api/cam/gcode")
def api_generate_gcode(req: GCodeRequest) -> Dict[str, Any]:
    profile = _get_profile_or_404(req.config.machine_profile_id)
    result = generate_gcode(req, profile)
    return result.model_dump()


@app.post("/api/cam/validate-gcode")
def api_validate_gcode(payload: Dict[str, Any]) -> Dict[str, Any]:
    gcode = str(payload.get("gcode", ""))
    profile_id = str(payload.get("machine_profile_id", "arduino-nano-pen"))
    profile = _get_profile_or_404(profile_id)
    return validate_gcode(gcode, profile)


# ---------- Exports ----------
@app.get("/api/projects/{project_id}/export/report")
def api_export_report(project_id: str) -> Response:
    proj = db.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="Project not found")
    report = proj.get("analysis", {})
    md = [
        f"# CNC PCB Studio Analysis Report: {proj['name']}",
        f"- **Project ID**: {proj['id']}",
        f"- **Dimensions**: {report.get('pcb_width', 0)} x {report.get('pcb_height', 0)} mm ({report.get('pcb_area', 0)} mm²)",
        f"- **Layers**: {report.get('layer_count', 0)}",
        f"- **Traces**: {report.get('trace_count', 0)} | **Pads**: {report.get('pad_count', 0)} | **Holes**: {report.get('hole_count', 0)}",
        f"- **Board Outline**: {'Yes' if report.get('has_board_outline') else 'Missing'}",
        f"- **Complexity**: {report.get('estimated_complexity', 'N/A')}",
        f"- **Confidence**: {int(report.get('confidence_level', 0)*100)}% ({report.get('confidence_label', '')})",
        "",
        "## Detected Errors",
        *(f"- {e}" for e in (report.get("detected_errors") or ["None"])),
        "",
        "## Missing Information",
        *(f"- {m}" for m in (report.get("missing_information") or ["None"])),
        "",
        "## Recommendations",
        *(f"- {r}" for r in (report.get("recommendations") or ["None"])),
    ]
    return Response(
        content="\n".join(md),
        media_type="text/markdown",
        headers={"Content-Disposition": f'attachment; filename="{proj["name"]}_analysis.md"'},
    )


@app.get("/api/projects/{project_id}/export/geometry")
def api_export_geometry(project_id: str) -> Response:
    proj = db.get_project(project_id)
    if proj is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return Response(
        content=json.dumps(proj.get("geometry", {}), indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{proj["name"]}_geometry.json"'},
    )


@app.get("/api/projects/{project_id}/files/{file_id}/download")
def api_download_source_file(project_id: str, file_id: str) -> Response:
    _, _, target, stored = _find_file_and_project(project_id, file_id)
    return Response(
        content=stored.read_bytes(),
        media_type=target.mime_type,
        headers={"Content-Disposition": f'attachment; filename="{target.file_name}"'},
    )


# ---------- Static Frontend Serving (Production / Serverless fallback) ----------
FRONTEND_DIST = BASE_DIR.parent / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/")
    def serve_spa_root() -> FileResponse:
        return FileResponse(str(FRONTEND_DIST / "index.html"))

    @app.get("/{full_path:path}")
    def serve_spa_fallback(full_path: str) -> FileResponse:
        if full_path.startswith("api/") or full_path.startswith("ws/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = FRONTEND_DIST / full_path
        if candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
