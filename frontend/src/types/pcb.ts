export type DashboardSection =
  | 'overview'
  | 'new_project'
  | 'upload'
  | 'analysis'
  | 'layers'
  | 'editor'
  | 'toolpath'
  | 'gcode'
  | 'machine_control'
  | 'monitoring'
  | 'history'
  | 'settings';

export type LayerRole =
  | 'top_copper'
  | 'bottom_copper'
  | 'top_soldermask'
  | 'bottom_soldermask'
  | 'top_silkscreen'
  | 'bottom_silkscreen'
  | 'board_outline'
  | 'drill'
  | 'vector_art'
  | 'image_trace'
  | 'stl_projection'
  | 'unknown';

export type SourceFormat =
  | 'gerber'
  | 'excellon'
  | 'png'
  | 'jpg'
  | 'pdf'
  | 'svg'
  | 'dxf'
  | 'stl'
  | 'zip'
  | 'unknown';

export interface Point2D {
  x: number;
  y: number;
}

export interface TraceSegment {
  id: string;
  layer_id: string;
  points: Point2D[];
  width: number;
  net?: string | null;
}

export interface PadFeature {
  id: string;
  layer_id: string;
  x: number;
  y: number;
  shape: 'circle' | 'rect' | 'obround' | 'polygon';
  width: number;
  height: number;
  rotation?: number;
  drill_diameter?: number | null;
}

export interface HoleFeature {
  id: string;
  layer_id: string;
  x: number;
  y: number;
  diameter: number;
  plated: boolean;
}

export interface CopperRegion {
  id: string;
  layer_id: string;
  points: Point2D[];
  holes?: Point2D[][];
}

export interface OutlinePolygon {
  id: string;
  layer_id: string;
  points: Point2D[];
  closed: boolean;
}

export interface PCBLayer {
  id: string;
  name: string;
  file_name: string;
  role: LayerRole;
  source_format: SourceFormat;
  visible: boolean;
  color: string;
  confidence: number;
  trace_count: number;
  pad_count: number;
  hole_count: number;
  region_count: number;
  outline_count: number;
}

export interface PCBGeometry {
  units: 'mm';
  width: number;
  height: number;
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
  layers: PCBLayer[];
  traces: TraceSegment[];
  pads: PadFeature[];
  holes: HoleFeature[];
  regions: CopperRegion[];
  outlines: OutlinePolygon[];
}

export interface FileClassification {
  file_id: string;
  file_name: string;
  extension: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  detected_format: SourceFormat;
  suggested_role: LayerRole;
  confidence: number;
  status: 'uploaded' | 'classified' | 'parsed' | 'warning' | 'error';
  notes: string[];
  metadata: Record<string, any>;
}

export interface AnalysisReport {
  pcb_width: number;
  pcb_height: number;
  pcb_area: number;
  trace_count: number;
  pad_count: number;
  hole_count: number;
  region_count: number;
  has_board_outline: boolean;
  layer_count: number;
  estimated_complexity: 'Low' | 'Medium' | 'High' | 'Very High';
  confidence_level: number;
  confidence_label: 'High' | 'Moderate' | 'Low - Verification Required';
  source_formats: string[];
  detected_errors: string[];
  missing_information: string[];
  recommendations: string[];
}

export type ToolpathMode = 'pcb_drawing' | 'isolation_routing' | 'pcb_drilling' | 'board_outline';
export type ToolType = 'pen_marker' | 'v_bit_30' | 'v_bit_60' | 'endmill_flat' | 'drill_bit';

export interface ToolpathConfig {
  mode: ToolpathMode;
  machine_profile_id: string;
  included_layers: string[];
  tool_diameter: number;
  tool_type: ToolType;
  draw_speed: number;
  travel_speed: number;
  safe_z: number;
  working_z: number;
  step_over: number;
  cutting_depth: number;
  passes: number;
  origin_x: number;
  origin_y: number;
  target_width?: number | null;
  target_height?: number | null;
  fill_pads: boolean;
  outline_tabs: boolean;
  z_control_mode?: 'servo' | 'linear_z' | 'spindle_pwm' | null;
  servo_up_angle: number;
  servo_down_angle: number;
}

export interface ToolpathMove {
  x: number;
  y: number;
  z: number;
  move_type: 'travel' | 'draw' | 'mill' | 'drill' | 'outline';
  feed: number;
  tool_down: boolean;
}

export interface ToolpathResult {
  mode: string;
  moves: ToolpathMove[];
  total_distance_mm: number;
  cutting_distance_mm: number;
  travel_distance_mm: number;
  estimated_duration_sec: number;
  bounds: {
    min_x: number;
    min_y: number;
    max_x: number;
    max_y: number;
  };
  warnings: string[];
  errors: string[];
  valid: boolean;
}

export interface GCodeResult {
  gcode: string;
  line_count: number;
  estimated_duration_sec: number;
  profile_id: string;
  warnings: string[];
  errors: string[];
  valid: boolean;
}

export interface MachineProfile {
  id: string;
  name: string;
  controller: 'arduino_nano_custom' | 'arduino_nano_teaching' | 'grbl' | 'esp32_fluidnc';
  firmware_type: string;
  baud_rate: number;
  work_area_x: number;
  work_area_y: number;
  work_area_z: number;
  z_control_mode: 'servo' | 'linear_z' | 'spindle_pwm';
  servo_pen_up_angle: number;
  servo_pen_down_angle: number;
  max_feed_rate: number;
  max_travel_rate: number;
  supports_arcs: boolean;
  supports_spindle: boolean;
  motor_type: string;
  driver_type: string;
  supports_milling: boolean;
  description: string;
}

export interface PCBProject {
  id: string;
  name: string;
  description: string;
  machine_profile_id: string;
  status: string;
  pcb_width: number;
  pcb_height: number;
  layer_count: number;
  confidence: number;
  files: FileClassification[];
  geometry: PCBGeometry;
  analysis: AnalysisReport;
  toolpath_config: Partial<ToolpathConfig>;
  last_gcode: string;
  created_at: string;
  updated_at: string;
}

export interface HistoryItem {
  id: string;
  project_id: string | null;
  action: string;
  status: string;
  details: string;
  created_at: string;
}

export interface MachineTelemetry {
  connected: boolean;
  connectionMode: 'disconnected' | 'web_serial' | 'local_bridge' | 'firebase_remote' | 'virtual_sim';
  status: 'DISCONNECTED' | 'IDLE' | 'RUNNING' | 'PAUSED' | 'ALARM' | 'ESTOP';
  x: number;
  y: number;
  z: number;
  penDown: boolean;
  servoAngle: number;
  currentOperation: string;
  progressPercent: number;
  currentLine: number;
  totalLines: number;
  elapsedSec: number;
  estimatedRemainingSec: number;
  calibrated: boolean;
  hardwareValidated: boolean;
}
