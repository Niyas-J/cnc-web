/*
 * CNC PCB Studio - Arduino Nano Custom Pen Plotter Firmware (v2.0)
 * Hardware: Arduino Nano + 2x Stepper Motors (X, Y) + 1x Servo (Z Pen UP/DOWN)
 *
 * PRESERVED HARDWARE PINOUT:
 *   X-Axis ULN2003 IN1..IN4 : D2, D3, D4, D5
 *   Y-Axis ULN2003 IN1..IN4 : D6, D7, D8, D10
 *   Z-Axis Pen Servo        : D9
 *   Optional Limit Switches : D11 (X), D12 (Y) wired to GND (INPUT_PULLUP)
 *   Optional Current Sense  : A0 (X), A1 (Y)
 *
 * NOTE: This is NOT GRBL. It implements the CNC PCB Studio custom serial protocol at 115200 baud.
 * Every command returns a line starting with "OK ..." or "ERROR ...".
 *
 * Supported Commands:
 *   PING                              -> OK PONG CNC_NANO_V2
 *   STATUS                            -> OK STATUS X0.00 Y0.00 SX0 SY0 Z90 STATE IDLE SW 0
 *   JOG DX<mm> DY<mm> [F<mm/min>]     -> OK JOGGED X.. Y.. SX.. SY..
 *   MOVE X<mm> Y<mm> [F<mm/min>]      -> OK MOVED X.. Y.. SX.. SY..
 *   PENUP | PEN UP | UP               -> OK PENUP Z50 (D9 -> 50 deg)
 *   PENDOWN | PEN DOWN | DOWN         -> OK PENDOWN Z30 (D9 -> 30 deg)
 *   PEN ANGLE <0..180>                -> OK PEN_ANGLE <deg>
 *   ORIGIN                            -> OK ORIGIN_SET X0.00 Y0.00
 *   HOME                              -> OK HOMED_SWITCHES ... (if switches enabled)
 *                                        or OK HOMED_SOFT_ORIGIN ... (software reference only)
 *   PAUSE / RESUME                    -> OK PAUSED / OK RESUMED
 *   STOP                              -> OK ESTOP
 *   RESET                             -> OK RESET
 *   SET_STEPS X<sx> Y<sy>             -> OK STEPS_SET X.. Y..
 *   SET_SPEED F<mm/min>               -> OK SPEED_SET F..
 *   SET_ACCEL A<mm/s2>                -> OK ACCEL_SET A..
 *   SET_DELAY <us>                    -> OK DELAY_SET <us>
 *   SET_UP <deg> / SET_DOWN <deg>     -> OK PEN_UP_SET / OK PEN_DOWN_SET
 *   LIMITS X<mx> Y<my> [EN<0|1>]      -> OK LIMITS_SET X.. Y.. EN..
 *   IDLE_RELEASE <0|1>                -> OK RELEASE_SET <0|1>
 *   LIMIT_SW <0|1>                    -> OK LIMIT_SW <0|1>
 *   LOAD_SENSE <0|1> / CAL_LOAD       -> OK LOAD_SENSE / OK LOAD_CAL
 *   X+<steps> / X-<steps> / Y+ / Y-   -> OK JOGGED ...
 *   START / END / GSTART / GEND       -> OK START_SAVED / OK END_SAVED / OK MOVED ...
 */

#include <Servo.h>
#include <EEPROM.h>

// Preserved physical pin configuration
const int X_PINS[4] = {2, 3, 4, 5};
const int Y_PINS[4] = {6, 7, 8, 10};
const int SERVO_PIN = 9;
const int X_LIMIT_PIN = 11;
const int Y_LIMIT_PIN = 12;
const int X_LOAD_PIN = A0;
const int Y_LOAD_PIN = A1;

Servo penServo;

// Calibrated machine parameters
float stepsPerMmX = 130.0;
float stepsPerMmY = 130.0;
float defaultFeedMmMin = 400.0;
float accelMmSec2 = 40.0;          // Adjustable X/Y acceleration (mm/s^2)
unsigned long minStepDelayUs = 1400; // Safe torque floor for 28BYJ-48 + ULN2003
unsigned long maxRampDelayUs = 3200; // Starting ramp delay

int penUpAngle = 50;
int penDownAngle = 30;
int currentServoAngle = 50;

long stepPosX = 0;
long stepPosY = 0;
long returnStepX = 0;
long returnStepY = 0;

float minXMm = -400.0;
float minYMm = -400.0;
float maxXMm = 200.0;
float maxYMm = 200.0;
bool enforcePositiveBounds = false; // True after ORIGIN/LIMITS EN1 if desired
bool autoReleaseIdle = true;
volatile bool eStopActive = false;

bool loadSenseEnabled = false;
bool limitSwitchEnabled = false;
int baselineLoadX = 0;
int baselineLoadY = 0;
int loadThresholdDelta = 120;

struct SavedEepromBounds {
  unsigned long magic;
  long startX;
  long startY;
  long endX;
  long endY;
};
const unsigned long EEPROM_MAGIC = 12345678UL;
SavedEepromBounds savedBounds = { EEPROM_MAGIC, 0, 0, 0, 0 };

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

float curXMm() { return stepPosX / stepsPerMmX; }
float curYMm() { return stepPosY / stepsPerMmY; }

void stepAxis(int axis, int dir) {
  static int phaseX = 0;
  static int phaseY = 0;
  if (axis == 0) {
    phaseX = (phaseX + dir + 8) % 8;
    for (int i = 0; i < 4; i++) digitalWrite(X_PINS[i], HALF_STEP_SEQ[phaseX][i]);
  } else {
    phaseY = (phaseY + dir + 8) % 8;
    for (int i = 0; i < 4; i++) digitalWrite(Y_PINS[i], HALF_STEP_SEQ[phaseY][i]);
  }
}

void releaseMotors() {
  for (int i = 0; i < 4; i++) {
    digitalWrite(X_PINS[i], LOW);
    digitalWrite(Y_PINS[i], LOW);
  }
}

void calibrateLoadBaseline() {
  long sumX = 0;
  long sumY = 0;
  for (int i = 0; i < 32; i++) {
    sumX += analogRead(X_LOAD_PIN);
    sumY += analogRead(Y_LOAD_PIN);
    delay(2);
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

bool executeStepMove(long targetStepsX, long targetStepsY, float feedMmMin) {
  if (eStopActive) {
    Serial.println("ERROR ESTOP_ACTIVE Send RESET to clear emergency stop");
    return false;
  }

  long dx = abs(targetStepsX - stepPosX);
  long dy = abs(targetStepsY - stepPosY);
  if (dx == 0 && dy == 0) {
    return true;
  }

  int sx = (stepPosX < targetStepsX) ? 1 : -1;
  int sy = (stepPosY < targetStepsY) ? 1 : -1;
  long err = dx - dy;

  float distMm = hypot((targetStepsX - stepPosX) / stepsPerMmX, (targetStepsY - stepPosY) / stepsPerMmY);
  long totalTicks = max(dx, dy);

  unsigned long targetDelayUs = minStepDelayUs;
  if (totalTicks > 0 && distMm > 0.001f && feedMmMin > 1.0f) {
    float durationUs = (distMm / (feedMmMin / 60.0f)) * 1000000.0f;
    targetDelayUs = max(minStepDelayUs, (unsigned long)(durationUs / totalTicks));
  }

  // Compute acceleration ramp ticks from accelMmSec2
  float targetVelMmSec = feedMmMin / 60.0f;
  float accelDistMm = (targetVelMmSec * targetVelMmSec) / (2.0f * max(1.0f, accelMmSec2));
  long avgStepsPerMm = (long)((stepsPerMmX + stepsPerMmY) * 0.5f);
  long rampTicks = min(totalTicks / 3, max(20L, (long)(accelDistMm * avgStepsPerMm)));

  long tick = 0;
  while (stepPosX != targetStepsX || stepPosY != targetStepsY) {
    if (Serial.available()) {
      String peek = Serial.readStringUntil('\n');
      peek.trim();
      peek.toUpperCase();
      if (peek == "STOP") {
        eStopActive = true;
        penServo.write(penUpAngle);
        currentServoAngle = penUpAngle;
        releaseMotors();
        Serial.println("OK ESTOP");
        return false;
      } else if (peek == "PAUSE") {
        bool wasDown = (currentServoAngle == penDownAngle);
        penServo.write(penUpAngle);
        currentServoAngle = penUpAngle;
        releaseMotors();
        Serial.println("OK PAUSED");
        while (true) {
          if (Serial.available()) {
            String pcmd = Serial.readStringUntil('\n');
            pcmd.trim();
            pcmd.toUpperCase();
            if (pcmd == "RESUME") {
              if (wasDown) {
                penServo.write(penDownAngle);
                currentServoAngle = penDownAngle;
                delay(120);
              }
              Serial.println("OK RESUMED");
              break;
            } else if (pcmd == "STOP") {
              eStopActive = true;
              penServo.write(penUpAngle);
              currentServoAngle = penUpAngle;
              releaseMotors();
              Serial.println("OK ESTOP");
              return false;
            } else if (pcmd == "STATUS") {
              Serial.print("OK STATUS X"); Serial.print(curXMm(), 2);
              Serial.print(" Y"); Serial.print(curYMm(), 2);
              Serial.print(" SX"); Serial.print(stepPosX);
              Serial.print(" SY"); Serial.print(stepPosY);
              Serial.print(" Z"); Serial.print(currentServoAngle);
              Serial.print(" STATE PAUSED");
              Serial.print(" SW "); Serial.println(limitSwitchEnabled ? 1 : 0);
            }
          }
          delay(10);
        }
      } else if (peek == "STATUS") {
        Serial.print("OK STATUS X"); Serial.print(curXMm(), 2);
        Serial.print(" Y"); Serial.print(curYMm(), 2);
        Serial.print(" SX"); Serial.print(stepPosX);
        Serial.print(" SY"); Serial.print(stepPosY);
        Serial.print(" Z"); Serial.print(currentServoAngle);
        Serial.print(" STATE RUNNING");
        Serial.print(" SW "); Serial.println(limitSwitchEnabled ? 1 : 0);
      }
    }

    if ((tick & 7) == 0 && isLoadOrLimitTriggered()) {
      penServo.write(penUpAngle);
      currentServoAngle = penUpAngle;
      releaseMotors();
      Serial.println("ERROR LIMIT_OR_LOAD_TRIGGERED Motion halted");
      return false;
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

    unsigned long curDelay = targetDelayUs;
    if (rampTicks > 0 && maxRampDelayUs > targetDelayUs) {
      if (tick < rampTicks) {
        curDelay = maxRampDelayUs - ((maxRampDelayUs - targetDelayUs) * tick) / rampTicks;
      } else if (totalTicks - tick < rampTicks) {
        long rem = totalTicks - tick;
        curDelay = maxRampDelayUs - ((maxRampDelayUs - targetDelayUs) * rem) / rampTicks;
      }
    }

    delayMicroseconds(curDelay);
    tick++;
  }

  if (autoReleaseIdle) releaseMotors();
  return true;
}

bool hasParam(const String& cmd, const String& key) {
  return cmd.indexOf(key) >= 0;
}

bool parseFloatStrict(const String& cmd, const String& key, float& outVal) {
  int idx = cmd.indexOf(key);
  if (idx < 0) return false;
  int start = idx + key.length();
  int end = cmd.indexOf(' ', start);
  String sub = (end < 0) ? cmd.substring(start) : cmd.substring(start, end);
  sub.trim();
  if (sub.length() == 0) return false;
  char c0 = sub.charAt(0);
  if (!isDigit(c0) && c0 != '+' && c0 != '-' && c0 != '.') return false;
  outVal = sub.toFloat();
  return true;
}

bool parseLongStrict(const String& cmd, const String& key, long& outVal) {
  int idx = cmd.indexOf(key);
  if (idx < 0) return false;
  int start = idx + key.length();
  int end = cmd.indexOf(' ', start);
  String sub = (end < 0) ? cmd.substring(start) : cmd.substring(start, end);
  sub.trim();
  if (sub.length() == 0) return false;
  char c0 = sub.charAt(0);
  if (!isDigit(c0) && c0 != '+' && c0 != '-') return false;
  outVal = sub.toInt();
  return true;
}

void printPosSuffix() {
  Serial.print(" X"); Serial.print(curXMm(), 2);
  Serial.print(" Y"); Serial.print(curYMm(), 2);
  Serial.print(" SX"); Serial.print(stepPosX);
  Serial.print(" SY"); Serial.print(stepPosY);
  Serial.print(" Z"); Serial.println(currentServoAngle);
}

void handleCommand(String rawCmd) {
  String cmd = rawCmd;
  cmd.trim();
  if (cmd.length() == 0) return;
  cmd.toUpperCase();

  if (cmd == "PING") {
    Serial.println("OK PONG CNC_NANO_V2");
  }
  else if (cmd == "PAUSE") {
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    releaseMotors();
    Serial.println("OK PAUSED");
  }
  else if (cmd == "RESUME") {
    if (eStopActive) {
      Serial.println("ERROR ESTOP_ACTIVE");
      return;
    }
    Serial.println("OK RESUMED");
  }
  else if (cmd == "STOP") {
    eStopActive = true;
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    releaseMotors();
    Serial.println("OK ESTOP");
  }
  else if (cmd == "RESET") {
    eStopActive = false;
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    if (autoReleaseIdle) releaseMotors();
    Serial.println("OK RESET");
  }
  else if (cmd == "STATUS") {
    Serial.print("OK STATUS X"); Serial.print(curXMm(), 2);
    Serial.print(" Y"); Serial.print(curYMm(), 2);
    Serial.print(" SX"); Serial.print(stepPosX);
    Serial.print(" SY"); Serial.print(stepPosY);
    Serial.print(" Z"); Serial.print(currentServoAngle);
    Serial.print(" STATE "); Serial.print(eStopActive ? "ESTOP" : "IDLE");
    Serial.print(" SW "); Serial.println(limitSwitchEnabled ? 1 : 0);
  }
  else if (cmd == "PENUP" || cmd == "PEN UP" || cmd == "UP") {
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    delay(120);
    Serial.print("OK PENUP Z");
    Serial.println(currentServoAngle);
  }
  else if (cmd == "PENDOWN" || cmd == "PEN DOWN" || cmd == "DOWN") {
    if (eStopActive) {
      Serial.println("ERROR ESTOP_ACTIVE");
      return;
    }
    penServo.write(penDownAngle);
    currentServoAngle = penDownAngle;
    delay(120);
    Serial.print("OK PENDOWN Z");
    Serial.println(currentServoAngle);
  }
  else if (cmd.startsWith("PEN ANGLE ")) {
    float angF = 0;
    if (!parseFloatStrict(cmd, "ANGLE ", angF) || angF < 0.0f || angF > 180.0f) {
      Serial.println("ERROR INVALID_ANGLE Expected 0..180");
      return;
    }
    int ang = (int)angF;
    penServo.write(ang);
    currentServoAngle = ang;
    Serial.print("OK PEN_ANGLE ");
    Serial.println(ang);
  }
  else if (cmd.startsWith("SET_UP ")) {
    float angF = 0;
    if (!parseFloatStrict(cmd, "SET_UP ", angF) || angF < 0.0f || angF > 180.0f) {
      Serial.println("ERROR INVALID_ANGLE Expected 0..180");
      return;
    }
    penUpAngle = (int)angF;
    Serial.print("OK PEN_UP_SET ");
    Serial.println(penUpAngle);
  }
  else if (cmd.startsWith("SET_DOWN ")) {
    float angF = 0;
    if (!parseFloatStrict(cmd, "SET_DOWN ", angF) || angF < 0.0f || angF > 180.0f) {
      Serial.println("ERROR INVALID_ANGLE Expected 0..180");
      return;
    }
    penDownAngle = (int)angF;
    Serial.print("OK PEN_DOWN_SET ");
    Serial.println(penDownAngle);
  }
  else if (cmd.startsWith("JOG")) {
    float dx = 0.0f, dy = 0.0f, feed = defaultFeedMmMin;
    bool hasDx = parseFloatStrict(cmd, "DX", dx);
    bool hasDy = parseFloatStrict(cmd, "DY", dy);
    if (!hasDx && !hasDy) {
      Serial.println("ERROR INVALID_JOG Missing DX or DY");
      return;
    }
    if (hasParam(cmd, "F") && (!parseFloatStrict(cmd, "F", feed) || feed <= 0.0f || feed > 5000.0f)) {
      Serial.println("ERROR INVALID_FEED Feed must be 1..5000 mm/min");
      return;
    }
    float targetX = curXMm() + dx;
    float targetY = curYMm() + dy;
    float lowX = enforcePositiveBounds ? 0.0f : minXMm;
    float lowY = enforcePositiveBounds ? 0.0f : minYMm;
    if (targetX < lowX || targetX > maxXMm || targetY < lowY || targetY > maxYMm) {
      Serial.print("ERROR OUT_OF_BOUNDS Target (");
      Serial.print(targetX, 2); Serial.print(","); Serial.print(targetY, 2);
      Serial.println(") outside configured limits");
      return;
    }
    long txSteps = lround(targetX * stepsPerMmX);
    long tySteps = lround(targetY * stepsPerMmY);
    if (executeStepMove(txSteps, tySteps, feed)) {
      Serial.print("OK JOGGED");
      printPosSuffix();
    }
  }
  else if (cmd.startsWith("MOVE")) {
    float tx = curXMm(), ty = curYMm(), feed = defaultFeedMmMin;
    bool hasX = parseFloatStrict(cmd, "X", tx);
    bool hasY = parseFloatStrict(cmd, "Y", ty);
    if (!hasX && !hasY) {
      Serial.println("ERROR INVALID_MOVE Missing X or Y");
      return;
    }
    if (hasParam(cmd, "F") && (!parseFloatStrict(cmd, "F", feed) || feed <= 0.0f || feed > 5000.0f)) {
      Serial.println("ERROR INVALID_FEED Feed must be 1..5000 mm/min");
      return;
    }
    float lowX = enforcePositiveBounds ? 0.0f : minXMm;
    float lowY = enforcePositiveBounds ? 0.0f : minYMm;
    if (tx < lowX || tx > maxXMm || ty < lowY || ty > maxYMm) {
      Serial.println("ERROR OUT_OF_BOUNDS Move outside configured limits");
      return;
    }
    long txSteps = lround(tx * stepsPerMmX);
    long tySteps = lround(ty * stepsPerMmY);
    if (executeStepMove(txSteps, tySteps, feed)) {
      Serial.print("OK MOVED");
      printPosSuffix();
    }
  }
  else if (cmd.startsWith("STEPMOVE")) {
    long tx = stepPosX, ty = stepPosY;
    if (!parseLongStrict(cmd, "X", tx) && !parseLongStrict(cmd, "Y", ty)) {
      Serial.println("ERROR INVALID_STEPMOVE Missing X or Y");
      return;
    }
    parseLongStrict(cmd, "X", tx);
    parseLongStrict(cmd, "Y", ty);
    if (executeStepMove(tx, ty, defaultFeedMmMin)) {
      Serial.print("OK MOVED");
      printPosSuffix();
    }
  }
  else if (cmd.startsWith("X+") || cmd.startsWith("X-")) {
    long steps = cmd.substring(1).toInt();
    if (executeStepMove(stepPosX + steps, stepPosY, defaultFeedMmMin)) {
      Serial.print("OK JOGGED");
      printPosSuffix();
    }
  }
  else if (cmd.startsWith("Y+") || cmd.startsWith("Y-")) {
    long steps = cmd.substring(1).toInt();
    if (executeStepMove(stepPosX, stepPosY + steps, defaultFeedMmMin)) {
      Serial.print("OK JOGGED");
      printPosSuffix();
    }
  }
  else if (cmd == "ORIGIN") {
    stepPosX = 0;
    stepPosY = 0;
    returnStepX = 0;
    returnStepY = 0;
    Serial.println("OK ORIGIN_SET X0.00 Y0.00");
  }
  else if (cmd == "HOME") {
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    delay(120);
    if (limitSwitchEnabled) {
      // Physical limit-switch homing when switches are actually wired & enabled on D11/D12
      long maxHomeTicks = 60000L;
      while (digitalRead(X_LIMIT_PIN) == HIGH && maxHomeTicks-- > 0) {
        stepAxis(0, -1);
        delayMicroseconds(minStepDelayUs + 400);
      }
      maxHomeTicks = 60000L;
      while (digitalRead(Y_LIMIT_PIN) == HIGH && maxHomeTicks-- > 0) {
        stepAxis(1, -1);
        delayMicroseconds(minStepDelayUs + 400);
      }
      if (digitalRead(X_LIMIT_PIN) == LOW && digitalRead(Y_LIMIT_PIN) == LOW) {
        stepPosX = 0;
        stepPosY = 0;
        returnStepX = 0;
        returnStepY = 0;
        if (autoReleaseIdle) releaseMotors();
        Serial.println("OK HOMED_SWITCHES X0.00 Y0.00");
      } else {
        if (autoReleaseIdle) releaseMotors();
        Serial.println("ERROR HOME_SWITCH_NOT_FOUND Check limit switches on D11/D12");
      }
    } else {
      // Honest software-origin return when no physical limit switches exist
      if (executeStepMove(returnStepX, returnStepY, defaultFeedMmMin)) {
        Serial.println("OK HOMED_SOFT_ORIGIN X0.00 Y0.00 NOTE NO_LIMIT_SWITCHES");
      }
    }
  }
  else if (cmd.startsWith("SET_STEPS")) {
    float sx = stepsPerMmX, sy = stepsPerMmY;
    bool hasX = parseFloatStrict(cmd, "X", sx);
    bool hasY = parseFloatStrict(cmd, "Y", sy);
    if (!hasX && !hasY) {
      float single = 0;
      if (!parseFloatStrict(cmd, "SET_STEPS ", single)) {
        Serial.println("ERROR INVALID_STEPS Provide X<val> Y<val>");
        return;
      }
      sx = single;
      sy = single;
    }
    if (sx < 5.0f || sx > 4000.0f || sy < 5.0f || sy > 4000.0f) {
      Serial.println("ERROR INVALID_STEPS Range 5..4000");
      return;
    }
    stepsPerMmX = sx;
    stepsPerMmY = sy;
    Serial.print("OK STEPS_SET X"); Serial.print(stepsPerMmX, 2);
    Serial.print(" Y"); Serial.println(stepsPerMmY, 2);
  }
  else if (cmd.startsWith("SET_SPEED")) {
    float f = 0;
    if (!parseFloatStrict(cmd, "F", f) && !parseFloatStrict(cmd, "SET_SPEED ", f)) {
      Serial.println("ERROR INVALID_SPEED Missing F");
      return;
    }
    if (f < 20.0f || f > 5000.0f) {
      Serial.println("ERROR INVALID_SPEED Range 20..5000 mm/min");
      return;
    }
    defaultFeedMmMin = f;
    Serial.print("OK SPEED_SET F"); Serial.println(defaultFeedMmMin, 1);
  }
  else if (cmd.startsWith("SET_ACCEL")) {
    float a = 0;
    if (!parseFloatStrict(cmd, "A", a) && !parseFloatStrict(cmd, "SET_ACCEL ", a)) {
      Serial.println("ERROR INVALID_ACCEL Missing A");
      return;
    }
    if (a < 2.0f || a > 500.0f) {
      Serial.println("ERROR INVALID_ACCEL Range 2..500 mm/s2");
      return;
    }
    accelMmSec2 = a;
    Serial.print("OK ACCEL_SET A"); Serial.println(accelMmSec2, 1);
  }
  else if (cmd.startsWith("SET_DELAY ")) {
    long d = 0;
    if (!parseLongStrict(cmd, "SET_DELAY ", d) || d < 400 || d > 6000) {
      Serial.println("ERROR INVALID_DELAY Range 400..6000 us");
      return;
    }
    minStepDelayUs = (unsigned long)d;
    Serial.print("OK DELAY_SET "); Serial.println(minStepDelayUs);
  }
  else if (cmd.startsWith("LIMITS")) {
    float mx = maxXMm, my = maxYMm;
    long en = enforcePositiveBounds ? 1 : 0;
    parseFloatStrict(cmd, "X", mx);
    parseFloatStrict(cmd, "Y", my);
    parseLongStrict(cmd, "EN", en);
    if (mx < 10.0f || mx > 1000.0f || my < 10.0f || my > 1000.0f) {
      Serial.println("ERROR INVALID_LIMITS Range 10..1000 mm");
      return;
    }
    maxXMm = mx;
    maxYMm = my;
    enforcePositiveBounds = (en != 0);
    Serial.print("OK LIMITS_SET X"); Serial.print(maxXMm, 1);
    Serial.print(" Y"); Serial.print(maxYMm, 1);
    Serial.print(" EN"); Serial.println(enforcePositiveBounds ? 1 : 0);
  }
  else if (cmd.startsWith("IDLE_RELEASE ")) {
    autoReleaseIdle = cmd.substring(13).toInt() != 0;
    if (autoReleaseIdle) releaseMotors();
    Serial.print("OK RELEASE_SET "); Serial.println(autoReleaseIdle ? 1 : 0);
  }
  else if (cmd.startsWith("LIMIT_SW ")) {
    limitSwitchEnabled = cmd.substring(9).toInt() != 0;
    Serial.print("OK LIMIT_SW "); Serial.println(limitSwitchEnabled ? 1 : 0);
  }
  else if (cmd == "CAL_LOAD") {
    calibrateLoadBaseline();
    Serial.print("OK LOAD_CAL X"); Serial.print(baselineLoadX);
    Serial.print(" Y"); Serial.println(baselineLoadY);
  }
  else if (cmd.startsWith("LOAD_SENSE ")) {
    loadSenseEnabled = cmd.substring(11).toInt() != 0;
    if (loadSenseEnabled) calibrateLoadBaseline();
    Serial.print("OK LOAD_SENSE "); Serial.println(loadSenseEnabled ? 1 : 0);
  }
  else if (cmd.startsWith("LOAD_THRESH ")) {
    loadThresholdDelta = constrain(cmd.substring(12).toInt(), 15, 900);
    Serial.print("OK LOAD_THRESH "); Serial.println(loadThresholdDelta);
  }
  else if (cmd.startsWith("SET_STEP_POS ")) {
    long sx = stepPosX, sy = stepPosY;
    parseLongStrict(cmd, "X", sx);
    parseLongStrict(cmd, "Y", sy);
    stepPosX = sx;
    stepPosY = sy;
    returnStepX = sx;
    returnStepY = sy;
    Serial.print("OK STEP_POS_SET"); printPosSuffix();
  }
  else if (cmd == "START") {
    savedBounds.magic = EEPROM_MAGIC;
    savedBounds.startX = stepPosX;
    savedBounds.startY = stepPosY;
    EEPROM.put(0, savedBounds);
    returnStepX = stepPosX;
    returnStepY = stepPosY;
    Serial.print("OK START_SAVED"); printPosSuffix();
  }
  else if (cmd == "END") {
    savedBounds.magic = EEPROM_MAGIC;
    savedBounds.endX = stepPosX;
    savedBounds.endY = stepPosY;
    EEPROM.put(0, savedBounds);
    Serial.print("OK END_SAVED"); printPosSuffix();
  }
  else if (cmd == "GSTART") {
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    if (executeStepMove(savedBounds.startX, savedBounds.startY, defaultFeedMmMin)) {
      Serial.print("OK GSTART"); printPosSuffix();
    }
  }
  else if (cmd == "GEND") {
    penServo.write(penUpAngle);
    currentServoAngle = penUpAngle;
    if (executeStepMove(savedBounds.endX, savedBounds.endY, defaultFeedMmMin)) {
      Serial.print("OK GEND"); printPosSuffix();
    }
  }
  else {
    Serial.print("ERROR UNKNOWN_CMD ");
    Serial.println(cmd);
  }
}

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 4; i++) {
    pinMode(X_PINS[i], OUTPUT);
    pinMode(Y_PINS[i], OUTPUT);
  }
  pinMode(X_LIMIT_PIN, INPUT_PULLUP);
  pinMode(Y_LIMIT_PIN, INPUT_PULLUP);
  penServo.attach(SERVO_PIN);
  penServo.write(penUpAngle);
  EEPROM.get(0, savedBounds);
  if (savedBounds.magic != EEPROM_MAGIC) {
    savedBounds.magic = EEPROM_MAGIC;
    savedBounds.startX = 0; savedBounds.startY = 0;
    savedBounds.endX = 0; savedBounds.endY = 0;
    EEPROM.put(0, savedBounds);
  }
  calibrateLoadBaseline();
  Serial.println("READY CNC_NANO_V2");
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
