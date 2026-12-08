# CNC PCB STUDIO

**Design. Analyse. Convert. Manufacture.**

CNC PCB Studio is an open-source, deterministic PCB analysis, CAM toolpath generation, G-code simulation, and CNC machine control platform.

## Key Capabilities

- **Multi-Format PCB Ingestion & Classification**: RS-274X Gerber (`.gbr`, `.gtl`, `.gbl`, `.gko`, `.gts`, `.gbs`, `.gto`, `.gbo`), Gerber ZIP archives, Excellon drill files (`.drl`, `.xln`), SVG, DXF, PDF, PNG/JPG (with threshold & DPI controls), and STL 3D orthographic/Z-slice projections.
- **Interactive 2D PCB Preview & Editor**: Pan, zoom, rotate, grid, measurement tool, layer visibility/colors, trace/pad/hole/outline selection & editing, mirror/rotate/origin normalization, aspect-locked resize, undo/redo.
- **4 Manufacturing CAM Modes**:
  - **Mode A**: PCB Drawing (Pen / Etch Marker)
  - **Mode B**: PCB Isolation Routing (Shapely polygon offset contours)
  - **Mode C**: PCB Drilling (Excellon / hole plunge cycles)
  - **Mode D**: Board Outline
- **G-Code Postprocessor & 2D/3D Simulator**: Machine-specific G-code generation, syntax highlighting, validation, and Three.js 3D + 2D Canvas playback simulator.
- **Hardware Abstraction Layer (HAL) & Web Serial**: Dedicated custom serial protocol for Arduino Nano (2 steppers + ULN2003 + servo Z pen lifter), plus GRBL 1.1 and ESP32 FluidNC profiles, safety checklist, manual jogging, and live monitoring.
- **Arduino Nano Firmware**: Included at [`firmware/cnc_pcb_nano/cnc_pcb_nano.ino`](firmware/cnc_pcb_nano/cnc_pcb_nano.ino).

## Local Development

```powershell
# Backend
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
backend\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --reload --port 8000

# Frontend (in another terminal)
cd frontend
npm install
npm run dev
```

Or run `.\start.ps1` from the repository root.
