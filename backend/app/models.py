"""Pydantic data models for PCB geometry, analysis, CAM toolpaths, and projects."""
from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


LayerRole = Literal[
    "top_copper",
    "bottom_copper",
    "top_soldermask",
    "bottom_soldermask",
    "top_silkscreen",
    "bottom_silkscreen",
    "board_outline",
    "drill",
    "vector_art",
    "image_trace",
    "stl_projection",
    "unknown",
]

SourceFormat = Literal[
    "gerber",
    "excellon",
    "png",
    "jpg",
    "pdf",
    "svg",
    "dxf",
    "stl",
    "zip",
    "unknown",
]


class Point2D(BaseModel):
    x: float
    y: float


class TraceSegment(BaseModel):
    id: str
    layer_id: str
    points: List[Point2D]
    width: float = 0.25
    net: Optional[str] = None


class PadFeature(BaseModel):
    id: str
    layer_id: str
    x: float
    y: float
    shape: Literal["circle", "rect", "obround", "polygon"] = "circle"
    width: float = 1.6
    height: float = 1.6
    rotation: float = 0.0
    drill_diameter: Optional[float] = None


class HoleFeature(BaseModel):
    id: str
    layer_id: str
    x: float
    y: float
    diameter: float = 0.8
    plated: bool = True


class CopperRegion(BaseModel):
    id: str
    layer_id: str
    points: List[Point2D]
    holes: List[List[Point2D]] = Field(default_factory=list)


class OutlinePolygon(BaseModel):
    id: str
    layer_id: str
    points: List[Point2D]
    closed: bool = True


class PCBLayer(BaseModel):
    id: str
    name: str
    file_name: str
    role: LayerRole = "unknown"
    source_format: SourceFormat = "unknown"
    visible: bool = True
    color: str = "#10B981"
    confidence: float = 1.0
    trace_count: int = 0
    pad_count: int = 0
    hole_count: int = 0
    region_count: int = 0
    outline_count: int = 0


class PCBGeometry(BaseModel):
    units: Literal["mm"] = "mm"
    width: float = 0.0
    height: float = 0.0
    min_x: float = 0.0
    min_y: float = 0.0
    max_x: float = 0.0
    max_y: float = 0.0
    layers: List[PCBLayer] = Field(default_factory=list)
    traces: List[TraceSegment] = Field(default_factory=list)
    pads: List[PadFeature] = Field(default_factory=list)
    holes: List[HoleFeature] = Field(default_factory=list)
    regions: List[CopperRegion] = Field(default_factory=list)
    outlines: List[OutlinePolygon] = Field(default_factory=list)


class FileClassification(BaseModel):
    file_id: str
    file_name: str
    extension: str
    mime_type: str
    size_bytes: int
    sha256: str
    detected_format: SourceFormat
    suggested_role: LayerRole
    confidence: float
    status: Literal["uploaded", "classified", "parsed", "warning", "error"] = "classified"
    notes: List[str] = Field(default_factory=list)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class AnalysisReport(BaseModel):
    pcb_width: float
    pcb_height: float
    pcb_area: float
    trace_count: int
    pad_count: int
    hole_count: int
    region_count: int
    has_board_outline: bool
    layer_count: int
    estimated_complexity: Literal["Low", "Medium", "High", "Very High"]
    confidence_level: float
    confidence_label: Literal["High", "Moderate", "Low - Verification Required"]
    source_formats: List[str] = Field(default_factory=list)
    detected_errors: List[str] = Field(default_factory=list)
    missing_information: List[str] = Field(default_factory=list)
    recommendations: List[str] = Field(default_factory=list)


class ImageExtractionOptions(BaseModel):
    threshold: int = 128
    use_adaptive: bool = False
    invert: bool = False
    denoise_kernel: int = 3
    dpi: float = 300.0
    target_width_mm: Optional[float] = None
    min_contour_area_px: int = 16
    extract_centerlines: bool = True


class PDFExtractionOptions(BaseModel):
    page_number: int = 1
    prefer_vectors: bool = True
    raster_dpi: float = 300.0
    threshold: int = 128
    invert: bool = False


class STLExtractionOptions(BaseModel):
    projection_axis: Literal["z_top", "z_bottom", "x_side", "y_side"] = "z_top"
    slice_z_mm: Optional[float] = None
    extract_mode: Literal["silhouette", "top_surface_edges", "z_slice"] = "top_surface_edges"


class ToolpathConfig(BaseModel):
    mode: Literal["pcb_drawing", "isolation_routing", "pcb_drilling", "board_outline"]
    machine_profile_id: str = "arduino-nano-pen"
    included_layers: List[str] = Field(default_factory=list)
    tool_diameter: float = 0.4
    tool_type: Literal["pen_marker", "v_bit_30", "v_bit_60", "endmill_flat", "drill_bit"] = "pen_marker"
    draw_speed: float = 600.0
    travel_speed: float = 1200.0
    safe_z: float = 5.0
    working_z: float = 0.0
    step_over: float = 0.2
    cutting_depth: float = 0.1
    passes: int = 1
    origin_x: float = 0.0
    origin_y: float = 0.0
    target_width: Optional[float] = None
    target_height: Optional[float] = None
    fill_pads: bool = True
    outline_tabs: bool = False
    z_control_mode: Optional[Literal["servo", "linear_z", "spindle_pwm"]] = None
    servo_up_angle: int = 90
    servo_down_angle: int = 30


class ToolpathMove(BaseModel):
    x: float
    y: float
    z: float
    move_type: Literal["travel", "draw", "mill", "drill", "outline"]
    feed: float
    tool_down: bool


class ToolpathResult(BaseModel):
    mode: str
    moves: List[ToolpathMove]
    total_distance_mm: float
    cutting_distance_mm: float
    travel_distance_mm: float
    estimated_duration_sec: float
    bounds: Dict[str, float]
    warnings: List[str] = Field(default_factory=list)
    errors: List[str] = Field(default_factory=list)
    valid: bool = True


class GCodeRequest(BaseModel):
    toolpath: ToolpathResult
    config: ToolpathConfig
    units: Literal["mm", "inch"] = "mm"
    positioning: Literal["absolute", "relative"] = "absolute"


class GCodeResult(BaseModel):
    gcode: str
    line_count: int
    estimated_duration_sec: float
    profile_id: str
    warnings: List[str] = Field(default_factory=list)
    errors: List[str] = Field(default_factory=list)
    valid: bool = True


class ProjectCreate(BaseModel):
    name: str
    description: str = ""
    machine_profile_id: str = "arduino-nano-pen"


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    machine_profile_id: Optional[str] = None
    geometry: Optional[PCBGeometry] = None
    analysis: Optional[AnalysisReport] = None
    toolpath_config: Optional[ToolpathConfig] = None
    last_gcode: Optional[str] = None
    status: Optional[str] = None
