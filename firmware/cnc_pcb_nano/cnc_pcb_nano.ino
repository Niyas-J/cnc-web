/*
 * CNC PCB Studio - Arduino Nano Custom Pen Plotter Firmware (v1.0)
 * Hardware: Arduino Nano + 2x Stepper Motors (X, Y) + 1x Servo (Z Pen UP/DOWN)
 *
 * IMPORTANT HARDWARE COMPATIBILITY NOTICE:
 * - If using ULN2003 driver boards: use 28BYJ-48 5V unipolar stepper motors (MODE_ULN2003).
 * - Do NOT connect NEMA 17 bipolar motors to ULN2003 boards! Use A4988/TMC2209 (MODE_STEP_DIR).
 *
 * Custom Serial Protocol (115200 baud, newline-terminated):
 *   PING                       -> OK PONG CNC_NANO_V1
 *   STATUS                     -> POS X0.00 Y0.00 Z90 STATE IDLE
 *   HOME                       -> OK HOMED
 *   ORIGIN                     -> OK ORIGIN_SET
 *   PEN UP                     -> OK PEN_UP
 *   PEN DOWN                   -> OK PEN_DOWN
 *   PEN ANGLE <deg>            -> OK PEN_ANGLE <deg>
 *   MOVE X<mm> Y<mm> F<mm/min> -> OK MOVED
 *   JOG DX<mm> DY<mm> F<mm/min>-> OK JOGGED
 *   STOP                       -> OK ESTOP
 *   RESET                      -> OK RESET
 */

#include <Servo.h>

// Uncomment ONE driver mode:
#define MODE_ULN2003
// #define MODE_STEP_DIR

// Pin Assignments
#ifdef MODE_ULN2003
  // X-axis ULN2003 IN1..IN4
  const int X_PINS[4] = {2, 3, 4, 5};
  // Y-axis ULN2003 IN1..IN4
  const int Y_PINS[4] = {6, 7, 8, 9};
  // Steps per mm for 28BYJ-48 (4096 half-steps/rev with 10mm pulley ~ 130.38 steps/mm)
  const float STEPS_PER_MM = 130.0;
#else
  const int X_STEP_PIN = 2;
  const int X_DIR_PIN  = 5;
  const int Y_STEP_PIN = 3;
  const int Y_DIR_PIN  = 6;
  const int EN_PIN     = 8;
  const float STEPS_PER_MM = 80.0; // GT2 20T belt + 1/16 microstepping
#endif

const int SERVO_PIN = 10;
Servo penServo;

int penUpAngle = 90;
int penDownAngle = 30;
int currentServoAngle = 90;

float curX = 0.0;
float curY = 0.0;
long stepPosX = 0;
long stepPosY = 0;

float maxXMm = 400.0;
float maxYMm = 400.0;
volatile bool eStopActive = false;

const int HALF_STEP_SEQ[8][4] = {
  {1, 0, 0, 0},
  {1, 1, 0, 0},
  {0, 1, 0, 0},
  {0, 1, 1, 0},
  {0, 0, 1, 0},
  {0, 0, 1, 1},
  {0, 0, 0, 1},
  {1, 0, 0, 1}
};

String inputBuf = "";

void stepAxis(int axis, int dir) {
#ifdef MODE_ULN2003
  static int phaseX = 0;
  static int phaseY = 0;
  if (axis == 0) {
    phaseX = (phaseX + dir + 8) % 8;
    for (int i = 0; i < 4; i++) digitalWrite(X_PINS[i], HALF_STEP_SEQ[phaseX][i]);
  } else {
    phaseY = (phaseY + dir + 8) % 8;
    for (int i = 0; i < 4; i++) digitalWrite(Y_PINS[i], HALF_STEP_SEQ[phaseY][i]);
  }
#else
  if (axis == 0) {
    digitalWrite(X_DIR_PIN, dir > 0 ? HIGH : LOW);
    digitalWrite(X_STEP_PIN, HIGH);
    delayMicroseconds(10);
    digitalWrite(X_STEP_PIN, LOW);
  } else {
    digitalWrite(Y_DIR_PIN, dir > 0 ? HIGH : LOW);
    digitalWrite(Y_STEP_PIN, HIGH);
    delayMicroseconds(10);
    digitalWrite(Y_STEP_PIN, LOW);
  }
#endif
}

void releaseMotors() {
#ifdef MODE_ULN2003
  for (int i = 0; i < 4; i++) {
    digitalWrite(X_PINS[i], LOW);
    digitalWrite(Y_PINS[i], LOW);
  }
#endif
}

void moveLinear(float targetX, float targetY, float feedMmMin, bool allowNegative = false) {
  if (eStopActive) {
    Serial.println("ERR ESTOP_ACTIVE");
    return;
  }
  float minLimit = allowNegative ? -maxXMm : 0.0;
  float minLimitY = allowNegative ? -maxYMm : 0.0;
  targetX = constrain(targetX, minLimit, maxXMm);
  targetY = constrain(targetY, minLimitY, maxYMm);

  long targetStepsX = lround(targetX * STEPS_PER_MM);
  long targetStepsY = lround(targetY * STEPS_PER_MM);

  long dx = abs(targetStepsX - stepPosX);
  long dy = abs(targetStepsY - stepPosY);
  int sx = (stepPosX < targetStepsX) ? 1 : -1;
  int sy = (stepPosY < targetStepsY) ? 1 : -1;
  long err = dx - dy;

  float distMm = hypot(targetX - curX, targetY - curY);
  long totalTicks = max(dx, dy);
  unsigned long stepDelayUs = 1200;
  if (totalTicks > 0 && distMm > 0.001 && feedMmMin > 1.0) {
    float durationUs = (distMm / (feedMmMin / 60.0)) * 1000000.0;
    stepDelayUs = max(800UL, (unsigned long)(durationUs / totalTicks));
  }

  while (stepPosX != targetStepsX || stepPosY != targetStepsY) {
    if (Serial.available()) {
      String peek = Serial.readStringUntil('\n');
      peek.trim();
      if (peek == "STOP") {
        eStopActive = true;
        penServo.write(penUpAngle);
        releaseMotors();
        Serial.println("OK ESTOP");
        return;
      }
    }

    long e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      stepPosX += sx;
      stepAxis(0, sx);
    }
    if (e2 < dx) {
      err += dx;
      stepPosY += sy;
      stepAxis(1, sy);
    }
    delayMicroseconds(stepDelayUs);
  }

  curX = stepPosX / STEPS_PER_MM;
  curY = stepPosY / STEPS_PER_MM;
  Serial.println("OK MOVED");
}

float parseParam(const String& cmd, const String& key, float fallback) {
  int idx = cmd.indexOf(key);
  if (idx < 0) return fallback;
  int start = idx + key.length();
  int end = cmd.indexOf(' ', start);
  String sub = (end < 0) ? cmd.substring(start) : cmd.substring(start, end);
  return sub.toFloat();
}

void handleCommand(String cmd) {
  cmd.trim();
  if (cmd.length() == 0) return;

  if (cmd == "PING") {
    Serial.println("OK PONG CNC_NANO_V1");
  } else if (cmd == "STOP") {
    eStopActive = true;
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    releaseMotors();
    Serial.println("OK ESTOP");
  } else if (cmd == "RESET") {
    eStopActive = false;
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    Serial.println("OK RESET");
  } else if (cmd == "STATUS") {
    Serial.print("POS X");
    Serial.print(curX, 2);
    Serial.print(" Y");
    Serial.print(curY, 2);
    Serial.print(" Z");
    Serial.print(currentServoAngle);
    Serial.print(" STATE ");
    Serial.println(eStopActive ? "ESTOP" : "IDLE");
  } else if (cmd == "PEN UP") {
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    delay(120);
    Serial.println("OK PEN_UP");
  } else if (cmd == "PEN DOWN") {
    if (eStopActive) { Serial.println("ERR ESTOP_ACTIVE"); return; }
    penServo.write(penDownAngle);
    currentServoAngle = penDownAngle;
    delay(120);
    Serial.println("OK PEN_DOWN");
  } else if (cmd.startsWith("PEN ANGLE ")) {
    int ang = constrain(cmd.substring(10).toInt(), 0, 180);
    penServo.write(ang);
    currentServoAngle = ang;
    Serial.print("OK PEN_ANGLE ");
    Serial.println(ang);
  } else if (cmd.startsWith("SET_UP ")) {
    penUpAngle = constrain(cmd.substring(7).toInt(), 0, 180);
    Serial.print("OK PEN_UP_SET ");
    Serial.println(penUpAngle);
  } else if (cmd.startsWith("SET_DOWN ")) {
    penDownAngle = constrain(cmd.substring(9).toInt(), 0, 180);
    Serial.print("OK PEN_DOWN_SET ");
    Serial.println(penDownAngle);
  } else if (cmd.startsWith("LIMITS ")) {
    maxXMm = max(10.0f, parseParam(cmd, "X", maxXMm));
    maxYMm = max(10.0f, parseParam(cmd, "Y", maxYMm));
    Serial.println("OK LIMITS_SET");
  } else if (cmd == "ORIGIN") {
    curX = 0.0;
    curY = 0.0;
    stepPosX = 0;
    stepPosY = 0;
    Serial.println("OK ORIGIN_SET");
  } else if (cmd == "HOME") {
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    moveLinear(0.0, 0.0, 1000.0, false);
    Serial.println("OK HOMED");
  } else if (cmd.startsWith("MOVE ")) {
    float tx = parseParam(cmd, "X", curX);
    float ty = parseParam(cmd, "Y", curY);
    float f  = parseParam(cmd, "F", 600.0);
    moveLinear(tx, ty, f, false);
  } else if (cmd.startsWith("JOG ")) {
    float dx = parseParam(cmd, "DX", 0.0);
    float dy = parseParam(cmd, "DY", 0.0);
    float f  = parseParam(cmd, "F", 600.0);
    moveLinear(curX + dx, curY + dy, f, true);
  } else {
    Serial.print("ERR UNKNOWN_CMD ");
    Serial.println(cmd);
  }
}

void setup() {
  Serial.begin(115200);
#ifdef MODE_ULN2003
  for (int i = 0; i < 4; i++) {
    pinMode(X_PINS[i], OUTPUT);
    pinMode(Y_PINS[i], OUTPUT);
  }
#else
  pinMode(X_STEP_PIN, OUTPUT);
  pinMode(X_DIR_PIN, OUTPUT);
  pinMode(Y_STEP_PIN, OUTPUT);
  pinMode(Y_DIR_PIN, OUTPUT);
  pinMode(EN_PIN, OUTPUT);
  digitalWrite(EN_PIN, LOW);
#endif
  penServo.attach(SERVO_PIN);
  penServo.write(penUpAngle);
  Serial.println("READY CNC_NANO_V1");
}

void loop() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (inputBuf.length() > 0) {
        handleCommand(inputBuf);
        inputBuf = "";
      }
    } else {
      inputBuf += c;
    }
  }
}
