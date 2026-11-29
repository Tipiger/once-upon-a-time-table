// Four coupled springs carry motion from the hanging cord through the knot to the loose ends.
// Positions are fractions of the cover width, independent of screen size or zoom.
export function createTasselMotion() {
  const position = [0, 0, 0, 0], speed = [0, 0, 0, 0];
  const drive = [.0016, .00065, .00145, .00265], stiffness = [245, 200, 140, 90], damping = [18, 16, 11, 8];
  let previousAngle, previousTime;
  return function sample(time, angle) {
    if (previousTime === undefined || time - previousTime > 160) {
      position.fill(0);
      speed.fill(0);
    } else {
      const dt = Math.max(.001, (time - previousTime) / 1000);
      const angularSpeed = Math.max(-9, Math.min(9, (angle - previousAngle) / dt));
      const steps = Math.ceil(dt * 120), step = dt / steps;
      for (let n = 0; n < steps; n++) {
        for (let i = 0; i < position.length; i++) {
          const upstream = i ? position[i - 1] : 0;
          const target = .78 * upstream - angularSpeed * drive[i];
          speed[i] += ((target - position[i]) * stiffness[i] - speed[i] * damping[i]) * step;
          position[i] += speed[i] * step;
        }
      }
    }
    previousTime = time;
    previousAngle = angle;
    if (position.every((p, i) => Math.abs(p) < .000045 && Math.abs(speed[i]) < .0005)) {
      position.fill(0);
      speed.fill(0);
      return null;
    }
    return position;
  };
}
