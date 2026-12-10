"""Configuration and default hardware profiles for CNC PCB Studio."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
if os.environ.get("VERCEL"):
    DATA_DIR = Path("/tmp/cnc_pcb_studio")
else:
    DATA_DIR = BASE_DIR / "data"
PROJECTS_DIR = DATA_DIR / "projects"
DB_PATH = DATA_DIR / "cnc_pcb_studio.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

MAX_UPLOAD_SIZE_BYTES = 100 * 1024 * 1024  # 100 MB

SUPPORTED_EXTENSIONS = {
    ".gbr", ".ger", ".gtl", ".gbl", ".gto", ".gbo", ".gts", ".gbs",
    ".gm1", ".gm2", ".gm3", ".gko", ".gd1", ".gg1", ".gp1", ".gp2",
    ".drl", ".xln", ".exc",
    ".zip",
    ".png", ".jpg", ".jpeg", ".bmp", ".webp",
    ".pdf",
    ".svg",
    ".dxf",
    ".stl",
}

DEFAULT_MACHINE_PROFILES = [
    {
        "id": "arduino-nano-teaching",
        "name": "Arduino Nano Teaching Plotter (9600 Baud User Sketch)",
        "controller": "arduino_nano_teaching",
        "firmware_type": "teaching_eeprom_9600",
        "baud_rate": 9600,
        "work_area_x": 160.0,
        "work_area_y": 155.0,
        "work_area_z": 20.0,
        "z_control_mode": "servo",
        "servo_pen_up_angle": 90,
        "servo_pen_down_angle": 20,
        "max_feed_rate": 1200.0,
        "max_travel_rate": 1800.0,
        "supports_arcs": False,
        "supports_spindle": False,
        "motor_type": "28BYJ-48 Unipolar (5V)",
        "driver_type": "ULN2003 (X:2-5, Y:6,7,8,10, Servo:9)",
        "supports_milling": False,
        "description": (
            "Matches your Arduino Nano Teaching Sketch (9600 baud, X+100/Y-100/START/END/GSTART/GEND/UP/DOWN/STATUS "
            "with EEPROM Start/End positions). Works immediately without re-flashing."
        ),
    },
    {
        "id": "arduino-nano-pen",
        "name": "Arduino Nano PCB Plotter (Custom Firmware)",
        "controller": "arduino_nano_custom",
        "firmware_type": "custom_nano_v1",
        "baud_rate": 115200,
        "work_area_x": 150.0,
        "work_area_y": 150.0,
        "work_area_z": 20.0,
        "z_control_mode": "servo",
        "servo_pen_up_angle": 90,
        "servo_pen_down_angle": 30,
        "max_feed_rate": 1200.0,
        "max_travel_rate": 1800.0,
        "supports_arcs": False,
        "supports_spindle": False,
        "motor_type": "28BYJ-48 Unipolar (5V)",
        "driver_type": "ULN2003",
        "supports_milling": False,
        "description": (
            "Initial hardware profile: Arduino Nano + 2x stepper motors + ULN2003 drivers + SG90/MG90S servo pen lifter. "
            "Uses custom serial protocol (not GRBL). Only suitable for pen/etch-marker plotting."
        ),
    },
    {
        "id": "grbl-mill-3018",
        "name": "GRBL 1.1 CNC Router / 3018 Pro",
        "controller": "grbl",
        "firmware_type": "grbl_1.1",
        "baud_rate": 115200,
        "work_area_x": 300.0,
        "work_area_y": 180.0,
        "work_area_z": 45.0,
        "z_control_mode": "linear_z",
        "servo_pen_up_angle": 90,
        "servo_pen_down_angle": 30,
        "max_feed_rate": 1500.0,
        "max_travel_rate": 3000.0,
        "supports_arcs": True,
        "supports_spindle": True,
        "motor_type": "NEMA 17 Bipolar",
        "driver_type": "A4988 / TMC2209",
        "supports_milling": True,
        "description": "Standard GRBL 1.1 Arduino CNC milling/drilling/plotting controller with bipolar NEMA 17 steppers.",
    },
    {
        "id": "esp32-fluidnc",
        "name": "ESP32 FluidNC / GRBL_ESP32 Controller",
        "controller": "esp32_fluidnc",
        "firmware_type": "fluidnc_v3",
        "baud_rate": 115200,
        "work_area_x": 220.0,
        "work_area_y": 220.0,
        "work_area_z": 50.0,
        "z_control_mode": "linear_z",
        "servo_pen_up_angle": 90,
        "servo_pen_down_angle": 30,
        "max_feed_rate": 2400.0,
        "max_travel_rate": 4000.0,
        "supports_arcs": True,
        "supports_spindle": True,
        "motor_type": "NEMA 17 Bipolar",
        "driver_type": "TMC2209",
        "supports_milling": True,
        "description": "High-speed ESP32-based CNC controller running FluidNC/GRBL_ESP32.",
    },
]
