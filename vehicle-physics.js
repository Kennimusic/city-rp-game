'use strict';
(function attachVehiclePhysics(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CityRPVehiclePhysics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createVehiclePhysics() {
  const CITY_SCALE = 1.3;
  const WORLD_WIDTH = 1600 * CITY_SCALE;
  const WORLD_HEIGHT = 1000 * CITY_SCALE;
  // These are server-coordinate measurements. The 3D client calls the same
  // functions after converting its local scene coordinates by CITY_SCALE.
  const ROAD_ROWS = [[310 * CITY_SCALE, 112], [575 * CITY_SCALE, 108], [845 * CITY_SCALE, 84]];
  const ROAD_COLS = [[550 * CITY_SCALE, 108], [1000 * CITY_SCALE, 108]];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function isDriveableRoad(x, y, margin = 0) {
    const px = Number(x), py = Number(y);
    const extra = Math.max(0, Number(margin) || 0);
    if (!Number.isFinite(px) || !Number.isFinite(py) || px < -extra || py < -extra || px > WORLD_WIDTH + extra || py > WORLD_HEIGHT + extra) return false;
    return ROAD_ROWS.some(([z, width]) => Math.abs(py - z) <= width / 2 + extra)
      || ROAD_COLS.some(([xx, width]) => Math.abs(px - xx) <= width / 2 + extra)
      || (Math.abs(px - 857 * CITY_SCALE) <= 42 + extra
        && py >= 845 * CITY_SCALE - extra
        && py <= 1000 * CITY_SCALE + extra);
  }

  function vehicleSteeringAngle(speed, steer) {
    // Front-wheel angle reduces progressively with speed for a stable high-speed turn.
    const ratio = Math.min(1, Math.abs(Number(speed) || 0) / 225);
    const maxAngle = 0.34 * (1 - 0.48 * ratio);
    return clamp(Number(steer) || 0, -1, 1) * maxAngle;
  }

  function vehicleDisplacement(yaw, speed, dt) {
    return {
      x: -Math.sin(Number(yaw) || 0) * (Number(speed) || 0) * dt,
      y: -Math.cos(Number(yaw) || 0) * (Number(speed) || 0) * dt
    };
  }

  function stepSubstep(state, input, dt) {
    const throttle = clamp(Number(input?.y) || 0, -1, 1);
    const targetSteer = clamp(Number(input?.x) || 0, -1, 1);
    const steerRate = Math.abs(targetSteer) > Math.abs(state.steer) ? 66 : 93; // 3x faster steering response, same client/server integrator.
    state.steer += (targetSteer - state.steer) * (1 - Math.exp(-steerRate * dt));

    if (throttle > 0) {
      state.speed = Math.min(225, state.speed + 310 * throttle * dt);
    } else if (throttle < 0) {
      if (state.speed > 1) state.speed = Math.max(0, state.speed - 620 * (-throttle) * dt);
      else state.speed = Math.max(-165, state.speed - 300 * (-throttle) * dt);
    } else {
      // Natural coast-down, without the old excessive drag that felt like input lag.
      state.speed *= Math.exp(-0.62 * dt);
      if (Math.abs(state.speed) < 0.12) state.speed = 0;
    }

    const wheelAngle = vehicleSteeringAngle(state.speed, state.steer);
    const wheelBase = 42;
    const yawRate = (state.speed / wheelBase) * Math.tan(wheelAngle);
    state.yaw -= yawRate * dt;
    state.wheelAngle = wheelAngle;
  }

  function stepVehicle(vehicle, input, dt) {
    const state = {
      yaw: Number(vehicle?.yaw) || 0,
      speed: Number(vehicle?.speed) || 0,
      steer: Number(vehicle?.steer) || 0,
      wheelAngle: Number(vehicle?.wheelAngle) || 0
    };
    const elapsed = clamp(Number(dt) || 0, 0, 0.12);
    // Server advances at 1/60 s (two substeps); the local browser advances at
    // 1/120 s (one substep). Both therefore execute the same integration steps.
    const substeps = Math.max(1, Math.ceil(elapsed / (1 / 120)));
    const h = elapsed / substeps;
    for (let i = 0; i < substeps; i++) stepSubstep(state, input, h);
    return state;
  }

  function nearestRoadPoint(x, y, margin = 8) {
    const candidates = [];
    const addRect = (minX, maxX, minY, maxY) => {
      const px = clamp(x, minX, maxX);
      const py = clamp(y, minY, maxY);
      candidates.push({ x: px, y: py, distance: Math.hypot(px - x, py - y) });
    };
    for (const [z, width] of ROAD_ROWS) addRect(0, WORLD_WIDTH, z - width / 2 - margin, z + width / 2 + margin);
    for (const [xx, width] of ROAD_COLS) addRect(xx - width / 2 - margin, xx + width / 2 + margin, 0, WORLD_HEIGHT);
    addRect(857 * CITY_SCALE - 42 - margin, 857 * CITY_SCALE + 42 + margin,
      845 * CITY_SCALE - margin, 1000 * CITY_SCALE + margin);
    candidates.sort((a, b) => a.distance - b.distance);
    return candidates[0];
  }

  function advanceVehicle(vehicle, input, x, y, dt, margin = 8) {
    const state = {
      yaw: Number(vehicle?.yaw) || 0,
      speed: Number(vehicle?.speed) || 0,
      steer: Number(vehicle?.steer) || 0,
      wheelAngle: Number(vehicle?.wheelAngle) || 0
    };
    const elapsed = clamp(Number(dt) || 0, 0, 0.12);
    const substeps = Math.max(1, Math.ceil(elapsed / (1 / 120)));
    const h = elapsed / substeps;
    let px = Number(x) || 0;
    let py = Number(y) || 0;
    let blocked = false;

    // Integrate heading, speed and position in the same 1/120 s substeps on
    // client and server, including through road junctions.
    for (let i = 0; i < substeps; i++) {
      const previousYaw = state.yaw;
      const previousSpeed = state.speed;
      stepSubstep(state, input, h);
      const delta = vehicleDisplacement(state.yaw, state.speed, h);
      const candidateX = px + delta.x;
      const candidateY = py + delta.y;
      if (isDriveableRoad(candidateX, candidateY, margin)) {
        px = candidateX;
        py = candidateY;
        continue;
      }

      blocked = true;
      state.yaw = previousYaw; // a blocked wheel must not spin the chassis in place
      // Do not snap the car to the globally nearest road rectangle: at junctions
      // that could pull it sideways onto a perpendicular street. Keep the last
      // valid position and bleed speed smoothly against the curb instead.
      const curbDeceleration = 180; // world units/s^2, progressive rather than an instantaneous speed multiplier
      state.speed = Math.sign(previousSpeed) * Math.max(0, Math.abs(previousSpeed) - curbDeceleration * h);
      if (Math.abs(state.speed) < 0.25) state.speed = 0;
    }
    return { ...state, x: px, y: py, blocked };
  }

  return {
    CITY_SCALE,
    isDriveableRoad,
    nearestRoadPoint,
    vehicleSteeringAngle,
    vehicleDisplacement,
    stepVehicle,
    advanceVehicle
  };
});
