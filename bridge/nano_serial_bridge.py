"""
CNC PCB Studio - Local USB Serial + Firebase Live Bridge (v1.0)
Connects your Arduino Nano (or GRBL/ESP32) via COM port to:
  1. Local WebSocket (ws://127.0.0.1:8765) for CNC PCB Studio in ANY browser
  2. Optional Firebase Realtime Database (--firebase-url) for remote live movements & telemetry

Usage:
  pip install pyserial websockets requests
  python nano_serial_bridge.py
  python nano_serial_bridge.py --port COM5 --baud 115200
  python nano_serial_bridge.py --firebase-url https://your-project-default-rtdb.firebaseio.com --device nano-1
"""
from __future__ import annotations

import argparse
import asyncio
import json
import re
import time
from typing import Any, Dict, Optional, Set

import requests
import serial
import serial.tools.list_ports
import websockets


def find_arduino_port() -> Optional[str]:
    ports = list(serial.tools.list_ports.comports())
    if not ports:
        return None
    for p in ports:
        desc = f"{p.description} {p.manufacturer or ''}".lower()
        if any(k in desc for k in ("ch340", "arduino", "ftdi", "usb-serial", "cp210")):
            return p.device
    return ports[0].device


class NanoBridge:
    def __init__(
        self,
        port: Optional[str],
        baud: int,
        ws_host: str,
        ws_port: int,
        firebase_url: Optional[str],
        firebase_auth: Optional[str],
        device_id: str,
    ) -> None:
        self.port_name = port
        self.baud = baud
        self.ws_host = ws_host
        self.ws_port = ws_port
        self.firebase_url = firebase_url.rstrip("/") if firebase_url else None
        self.firebase_auth = firebase_auth
        self.device_id = device_id

        self.ser: Optional[serial.Serial] = None
        self.clients: Set[Any] = set()
        self.serial_lock = asyncio.Lock()
        self.telemetry: Dict[str, Any] = {
            "connected": False,
            "port": "",
            "x": 0.0,
            "y": 0.0,
            "sx": 0,
            "sy": 0,
            "z": 90.0,
            "status": "DISCONNECTED",
            "lastLine": "",
            "updatedAt": time.time(),
        }

    def open_serial(self) -> None:
        target = self.port_name or find_arduino_port()
        if not target:
            raise RuntimeError("No USB serial COM port detected. Plug in Arduino Nano and check Device Manager.")
        print(f"[Bridge] Opening {target} @ {self.baud} baud...")
        self.ser = serial.Serial(target, self.baud, timeout=0.2)
        time.sleep(1.8)  # Wait for Arduino Nano DTR reset bootloader
        self.ser.reset_input_buffer()
        self.telemetry["connected"] = True
        self.telemetry["port"] = target
        self.telemetry["status"] = "IDLE"
        print(f"[Bridge] Connected to {target}")

    def _parse_line_into_telemetry(self, line: str) -> None:
        self.telemetry["lastLine"] = line
        self.telemetry["updatedAt"] = time.time()
        xm = re.search(r"\bX([+-]?[\d.]+)", line)
        ym = re.search(r"\bY([+-]?[\d.]+)", line)
        sxm = re.search(r"\bSX([+-]?\d+)", line)
        sym = re.search(r"\bSY([+-]?\d+)", line)
        zm = re.search(r"\bZ([+-]?[\d.]+)", line)
        if xm:
            self.telemetry["x"] = float(xm.group(1))
        if ym:
            self.telemetry["y"] = float(ym.group(1))
        if sxm:
            self.telemetry["sx"] = int(sxm.group(1))
        if sym:
            self.telemetry["sy"] = int(sym.group(1))
        if zm:
            self.telemetry["z"] = float(zm.group(1))
        if "ESTOP" in line:
            self.telemetry["status"] = "ESTOP"
        elif "IDLE" in line or "OK" in line:
            self.telemetry["status"] = "IDLE"

    async def send_serial_command(self, cmd: str) -> str:
        if not self.ser or not self.ser.is_open:
            raise RuntimeError("Serial port is not open")
        async with self.serial_lock:
            self.ser.write((cmd.strip() + "\n").encode("utf-8"))
            self.ser.flush()
            deadline = time.time() + 12.0
            while time.time() < deadline:
                if self.ser.in_waiting:
                    raw = self.ser.readline().decode("utf-8", errors="ignore").strip()
                    if raw:
                        self._parse_line_into_telemetry(raw)
                        await self.broadcast({"type": "serial_rx", "line": raw, "telemetry": self.telemetry})
                        return raw
                await asyncio.sleep(0.01)
            raise TimeoutError(f"Timeout waiting for response to: {cmd}")

    async def broadcast(self, payload: Dict[str, Any]) -> None:
        if not self.clients:
            return
        msg = json.dumps(payload)
        dead = []
        for ws in list(self.clients):
            try:
                await ws.send(msg)
            except Exception:
                dead.append(ws)
        for d in dead:
            self.clients.discard(d)

    async def ws_handler(self, websocket: Any) -> None:
        self.clients.add(websocket)
        await websocket.send(json.dumps({"type": "hello", "telemetry": self.telemetry}))
        try:
            async for raw_msg in websocket:
                try:
                    data = json.loads(raw_msg)
                except Exception:
                    data = {"type": "cmd", "cmd": str(raw_msg)}

                mtype = data.get("type", "cmd")
                if mtype == "list_ports":
                    ports = [
                        {"device": p.device, "description": p.description}
                        for p in serial.tools.list_ports.comports()
                    ]
                    await websocket.send(json.dumps({"type": "ports", "ports": ports}))
                elif mtype == "cmd":
                    cmd = str(data.get("cmd", "")).strip()
                    req_id = data.get("reqId")
                    try:
                        resp = await self.send_serial_command(cmd)
                        await websocket.send(
                            json.dumps({"type": "ack", "reqId": req_id, "cmd": cmd, "resp": resp, "telemetry": self.telemetry})
                        )
                    except Exception as exc:
                        await websocket.send(
                            json.dumps({"type": "error", "reqId": req_id, "cmd": cmd, "error": str(exc)})
                        )
        finally:
            self.clients.discard(websocket)

    async def serial_idle_reader(self) -> None:
        while True:
            if self.ser and self.ser.is_open and not self.serial_lock.locked():
                try:
                    if self.ser.in_waiting:
                        raw = self.ser.readline().decode("utf-8", errors="ignore").strip()
                        if raw:
                            self._parse_line_into_telemetry(raw)
                            await self.broadcast({"type": "serial_rx", "line": raw, "telemetry": self.telemetry})
                except Exception as exc:
                    print(f"[Bridge] Serial read error: {exc}")
                    self.telemetry["connected"] = False
                    self.telemetry["status"] = "DISCONNECTED"
                    await self.broadcast({"type": "status", "telemetry": self.telemetry})
            await asyncio.sleep(0.05)

    def _fb_url(self, path: str) -> str:
        url = f"{self.firebase_url}/cnc_machines/{self.device_id}/{path}.json"
        if self.firebase_auth:
            url += f"?auth={self.firebase_auth}"
        return url

    async def firebase_sync_loop(self) -> None:
        if not self.firebase_url:
            return
        print(f"[Firebase] Live sync enabled for device '{self.device_id}' -> {self.firebase_url}")
        last_pushed = 0.0
        while True:
            try:
                now = time.time()
                if now - last_pushed >= 0.4:
                    requests.put(self._fb_url("telemetry"), json=self.telemetry, timeout=4)
                    last_pushed = now

                r = requests.get(self._fb_url("commands"), timeout=4)
                if r.status_code == 200:
                    cmds = r.json()
                    if isinstance(cmds, dict):
                        for key in sorted(cmds.keys()):
                            item = cmds[key]
                            cmd_str = item.get("cmd") if isinstance(item, dict) else str(item)
                            if cmd_str:
                                print(f"[Firebase] Executing remote command: {cmd_str}")
                                try:
                                    await self.send_serial_command(cmd_str)
                                except Exception as exc:
                                    print(f"[Firebase] Command failed: {exc}")
                            requests.delete(self._fb_url(f"commands/{key}"), timeout=4)
                        requests.put(self._fb_url("telemetry"), json=self.telemetry, timeout=4)
            except Exception as exc:
                print(f"[Firebase] Sync warning: {exc}")
            await asyncio.sleep(0.35)

    async def run(self) -> None:
        self.open_serial()
        print(f"[Bridge] Local WebSocket listening on ws://{self.ws_host}:{self.ws_port}")
        async with websockets.serve(self.ws_handler, self.ws_host, self.ws_port):
            tasks = [asyncio.create_task(self.serial_idle_reader())]
            if self.firebase_url:
                tasks.append(asyncio.create_task(self.firebase_sync_loop()))
            await asyncio.gather(*tasks)


def main() -> None:
    parser = argparse.ArgumentParser(description="CNC PCB Studio Local USB Serial + Firebase Bridge")
    parser.add_argument("--port", help="Serial COM port (e.g. COM5). Auto-detects if omitted.")
    parser.add_argument("--baud", type=int, default=115200, help="Baud rate (default 115200)")
    parser.add_argument("--ws-host", default="127.0.0.1", help="WebSocket bind host")
    parser.add_argument("--ws-port", type=int, default=8765, help="WebSocket port (default 8765)")
    parser.add_argument("--firebase-url", help="Optional Firebase Realtime Database URL")
    parser.add_argument("--firebase-auth", help="Optional Firebase DB auth token/secret")
    parser.add_argument("--device", default="nano-cnc-1", help="Device ID in Firebase")
    args = parser.parse_args()

    bridge = NanoBridge(
        port=args.port,
        baud=args.baud,
        ws_host=args.ws_host,
        ws_port=args.ws_port,
        firebase_url=args.firebase_url,
        firebase_auth=args.firebase_auth,
        device_id=args.device,
    )
    asyncio.run(bridge.run())


if __name__ == "__main__":
    main()
