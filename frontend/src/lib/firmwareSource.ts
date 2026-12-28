export const ARDUINO_NANO_INO_SOURCE = `/*
 * CNC Plotter Controller - Arduino Nano Firmware (v2.0)
 * Hardware:
 *   X-Axis ULN2003 IN1..IN4 : D2, D3, D4, D5
 *   Y-Axis ULN2003 IN1..IN4 : D6, D7, D8, D10
 *   Z-Axis Pen Servo        : D9
 *   Baud Rate               : 115200
 *
 * Servo Configuration:
 *   Pin D9 | PEN UP: 50 deg | PEN DOWN: 30 deg
 */

#include <Servo.h>

const int X_PINS[4] = {2, 3, 4, 5};
const int Y_PINS[4] = {6, 7, 8, 10};
const int SERVO_PIN = 9;

Servo penServo;

float stepsPerMmX = 130.0;
float stepsPerMmY = 130.0;
float defaultFeedMmMin = 400.0;
float accelMmSec2 = 40.0;
unsigned long minStepDelayUs = 1400;
unsigned long maxRampDelayUs = 3200;

int penUpAngle = 50;
int penDownAngle = 30;
int currentServoAngle = 50;

long stepPosX = 0;
long stepPosY = 0;
float maxXMm = 150.0;
float maxYMm = 150.0;
bool enforceBounds = true;
bool autoReleaseIdle = true;
volatile bool eStopActive = false;

const int HALF_STEP_SEQ[8][4] = {
  {1, 0, 0, 0}, {1, 1, 0, 0}, {0, 1, 0, 0}, {0, 1, 1, 0},
  {0, 0, 1, 0}, {0, 0, 1, 1}, {0, 0, 0, 1}, {1, 0, 0, 1}
};

String inputBuf = "";
float curXMm() { return stepPosX / stepsPerMmX; }
float curYMm() { return stepPosY / stepsPerMmY; }

void stepAxis(int axis, int dir) {
  static int phaseX = 0, phaseY = 0;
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

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 4; i++) {
    pinMode(X_PINS[i], OUTPUT);
    pinMode(Y_PINS[i], OUTPUT);
  }
  penServo.attach(SERVO_PIN);
  penServo.write(penUpAngle); // D9 -> 50 deg (PEN UP)
  Serial.println("READY CNC_NANO_V2");
}
// Full sketch available at firmware/cnc_pcb_nano/cnc_pcb_nano.ino
`;
