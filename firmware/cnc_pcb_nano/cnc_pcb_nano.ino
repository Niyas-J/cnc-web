/*
 * CNC PCB Studio - Arduino Nano Custom Pen Plotter Firmware (v1.2)
 * Hardware: Arduino Nano + 2x Stepper Motors (X, Y) + 1x Servo (Z Pen UP/DOWN)
 *
 * IMPORTANT HARDWARE COMPATIBILITY NOTICE:
 * - If using ULN2003 driver boards: use 28BYJ-48 5V unipolar stepper motors (MODE_ULN2003).
 * - Do NOT connect NEMA 17 bipolar motors to ULN2003 boards! Use A4988/TMC2209 (MODE_STEP_DIR).
 * - For 28BYJ-48 + ULN2003, smooth ramping and >=1800 us step delay prevent stalling/tight binding.
 *
 * Optional Load / Stall Sense & Auto-Return Wiring:
 * - Current Shunt / ACS712 / Sense resistor -> A0 (X motor), A1 (Y motor)
 * - Mechanical Limit / String Tension Switch -> D11 (X), D12 (Y) wired to GND (INPUT_PULLUP)
 *
 * Custom Serial Protocol (115200 baud, newline-terminated):
 *   PING                        -> OK PONG CNC_NANO_V1
 *   STATUS                      -> POS X0.00 Y0.00 Z90 STATE IDLE
 *   HOME                        -> OK HOMED
 *   ORIGIN                      -> OK ORIGIN_SET
 *   PEN UP / PEN DOWN           -> OK PEN_UP / OK PEN_DOWN
 *   PEN ANGLE <deg>             -> OK PEN_ANGLE <deg>
 *   SET_UP <deg> / SET_DOWN <d> -> OK PEN_UP_SET / OK PEN_DOWN_SET
 *   SET_STEPS <steps_per_mm>    -> OK STEPS_SET <val>
 *   SET_DELAY <min_us>          -> OK DELAY_SET <us>
 *   IDLE_RELEASE <0|1>          -> OK RELEASE_SET <0|1>
 *   LOAD_SENSE <0|1>            -> OK LOAD_SENSE <0|1>
 *   LOAD_THRESH <adc_delta>     -> OK LOAD_THRESH <val>
 *   LIMIT_SW <0|1>              -> OK LIMIT_SW <0|1>
 *   CAL_LOAD                    -> OK LOAD_CAL X<b0> Y<b1>
 *   LIMITS X<mm> Y<mm>          -> OK LIMITS_SET
 *   MOVE X<mm> Y<mm> F<mm/min>  -> OK MOVED (or WARN LOAD_RETURN X.. Y..)
 *   JOG DX<mm> DY<mm> F<mm/min> -> OK MOVED (or WARN LOAD_RETURN X.. Y..)
 *   STOP / RESET                -> OK ESTOP / OK RESET
 */

#include <Servo.h>

// Uncomment ONE driver mode:
#define MODE_ULN2003
// #define MODE_STEP_DIR

#ifdef MODE_ULN2003
  const int X_PINS[4] = {2, 3, 4, 5};
  const int Y_PINS[4] = {6, 7, 8, 9};
  float stepsPerMm = 130.0;
  unsigned long minStepDelayUs = 1800; // Safe high-torque floor for 28BYJ-48 + ULN2003
  const unsigned long RAMP_START_DELAY_US = 3400;
#else
  const int X_STEP_PIN = 2;
  const int X_DIR_PIN  = 5;
  const int Y_STEP_PIN = 3;
  const int Y_DIR_PIN  = 6;
  const int EN_PIN     = 8;
  float stepsPerMm = 80.0;
  unsigned long minStepDelayUs = 450;
  const unsigned long RAMP_START_DELAY_US = 1400;
#endif

const int SERVO_PIN = 10;
const int X_LIMIT_PIN = 11;
const int Y_LIMIT_PIN = 12;
const int X_LOAD_PIN = A0;
const int Y_LOAD_PIN = A1;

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
bool autoReleaseIdle = true;

// Load & Limit sensing (disabled by default to avoid false triggers on unwired floating pins)
bool loadSenseEnabled = false;
bool limitSwitchEnabled = false;
int baselineLoadX = 0;
int baselineLoadY = 0;
int loadThresholdDelta = 120;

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

void calibrateLoadBaseline() {
  long sumX = 0;
  long sumY = 0;
  for (int i = 0; i < 32; i++) {
    sumX += analogRead(X_LOAD_PIN);
    sumY += analogRead(Y_LOAD_PIN);
    delay(3);
  }
  baselineLoadX = (int)(sumX / 32);
  baselineLoadY = (int)(sumY / 32);
}

bool isLoadOrLimitTriggered() {
  if (limitSwitchEnabled) {
    if (digitalRead(X_LIMIT_PIN) == LOW || digitalRead(Y_LIMIT_PIN) == LOW) {
      return true;
    }
  }
  if (loadSenseEnabled) {
    int vx = abs(analogRead(X_LOAD_PIN) - baselineLoadX);
    int vy = abs(analogRead(Y_LOAD_PIN) - baselineLoadY);
    if (vx >= loadThresholdDelta || vy >= loadThresholdDelta) {
      return true;
    }
  }
  return false;
}

void returnBackToOriginAfterLoad() {
  penServo.write(penUpAngle);
  currentServoAngle = penUpAngle;
  delay(120);

  // Move safely back to (0,0) ignoring load check on the return trip
  long dx = abs(0 - stepPosX);
  long dy = abs(0 - stepPosY);
  int sx = (stepPosX < 0) ? 1 : -1;
  int sy = (stepPosY < 0) ? 1 : -1;
  long err = dx - dy;

  while (stepPosX != 0 || stepPosY != 0) {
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
    delayMicroseconds(minStepDelayUs + 400);
  }

  curX = 0.0;
  curY = 0.0;
  if (autoReleaseIdle) releaseMotors();
  Serial.println("WARN LOAD_RETURN X0.00 Y0.00");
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

  long targetStepsX = lround(targetX * stepsPerMm);
  long targetStepsY = lround(targetY * stepsPerMm);

  long dx = abs(targetStepsX - stepPosX);
  long dy = abs(targetStepsY - stepPosY);
  int sx = (stepPosX < targetStepsX) ? 1 : -1;
  int sy = (stepPosY < targetStepsY) ? 1 : -1;
  long err = dx - dy;

  float distMm = hypot(targetX - curX, targetY - curY);
  long totalTicks = max(dx, dy);
  unsigned long targetDelayUs = minStepDelayUs;
  if (totalTicks > 0 && distMm > 0.001 && feedMmMin > 1.0) {
    float durationUs = (distMm / (feedMmMin / 60.0)) * 1000000.0;
    targetDelayUs = max(minStepDelayUs, (unsigned long)(durationUs / totalTicks));
  }

  long tick = 0;
  long rampTicks = min(totalTicks / 3, 180L);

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

    // Check motor load / tension limit every 8 steps
    if ((tick & 7) == 0 && isLoadOrLimitTriggered()) {
      returnBackToOriginAfterLoad();
      return;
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

    // Smooth trapezoidal acceleration/deceleration ramp to prevent stalling & tight binding
    unsigned long curDelay = targetDelayUs;
    if (rampTicks > 0 && RAMP_START_DELAY_US > targetDelayUs) {
      if (tick < rampTicks) {
        curDelay = RAMP_START_DELAY_US - ((RAMP_START_DELAY_US - targetDelayUs) * tick) / rampTicks;
      } else if (totalTicks - tick < rampTicks) {
        long rem = totalTicks - tick;
        curDelay = RAMP_START_DELAY_US - ((RAMP_START_DELAY_US - targetDelayUs) * rem) / rampTicks;
      }
    }

    delayMicroseconds(curDelay);
    tick++;
  }

  curX = stepPosX / stepsPerMm;
  curY = stepPosY / stepsPerMm;
  if (autoReleaseIdle) releaseMotors();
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
    if (autoReleaseIdle) releaseMotors();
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
  } else if (cmd.startsWith("SET_STEPS ")) {
    float s = cmd.substring(10).toFloat();
    if (s >= 5.0 && s <= 2000.0) stepsPerMm = s;
    Serial.print("OK STEPS_SET ");
    Serial.println(stepsPerMm, 2);
  } else if (cmd.startsWith("SET_DELAY ")) {
    long d = cmd.substring(10).toInt();
    minStepDelayUs = (unsigned long)constrain(d, 400L, 6000L);
    Serial.print("OK DELAY_SET ");
    Serial.println(minStepDelayUs);
  } else if (cmd.startsWith("IDLE_RELEASE ")) {
    autoReleaseIdle = cmd.substring(13).toInt() != 0;
    if (autoReleaseIdle) releaseMotors();
    Serial.print("OK RELEASE_SET ");
    Serial.println(autoReleaseIdle ? 1 : 0);
  } else if (cmd == "CAL_LOAD") {
    calibrateLoadBaseline();
    Serial.print("OK LOAD_CAL X");
    Serial.print(baselineLoadX);
    Serial.print(" Y");
    Serial.println(baselineLoadY);
  } else if (cmd.startsWith("LOAD_SENSE ")) {
    loadSenseEnabled = cmd.substring(11).toInt() != 0;
    if (loadSenseEnabled) calibrateLoadBaseline();
    Serial.print("OK LOAD_SENSE ");
    Serial.println(loadSenseEnabled ? 1 : 0);
  } else if (cmd.startsWith("LOAD_THRESH ")) {
    loadThresholdDelta = constrain(cmd.substring(12).toInt(), 15, 900);
    Serial.print("OK LOAD_THRESH ");
    Serial.println(loadThresholdDelta);
  } else if (cmd.startsWith("LIMIT_SW ")) {
    limitSwitchEnabled = cmd.substring(9).toInt() != 0;
    Serial.print("OK LIMIT_SW ");
    Serial.println(limitSwitchEnabled ? 1 : 0);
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
    moveLinear(0.0, 0.0, 600.0, false);
    Serial.println("OK HOMED");
  } else if (cmd.startsWith("MOVE ")) {
    float tx = parseParam(cmd, "X", curX);
    float ty = parseParam(cmd, "Y", curY);
    float f  = parseParam(cmd, "F", 500.0);
    moveLinear(tx, ty, f, false);
  } else if (cmd.startsWith("JOG ")) {
    float dx = parseParam(cmd, "DX", 0.0);
    float dy = parseParam(cmd, "DY", 0.0);
    float f  = parseParam(cmd, "F", 500.0);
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
  pinMode(X_LIMIT_PIN, INPUT_PULLUP);
  pinMode(Y_LIMIT_PIN, INPUT_PULLUP);
  penServo.attach(SERVO_PIN);
  penServo.write(penUpAngle);
  calibrateLoadBaseline();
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
