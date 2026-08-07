/**
 * Project geo points into AR screen space using the same FOV / pitch model as matcher.
 */
import { distanceM, initialBearingDeg, wrap180, type LatLon } from './bearing';
import { elevationAngleDeg } from './elevation';
import type { BuildingOutline, FootprintRing } from '../types';

export interface ProjectInputs {
  observer: LatLon;
  headingDeg: number;
  pitchDeg: number;
  fovDeg: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Project a lat/lon at a given height (meters AGL) into viewport pixels.
 * Returns null when the point is well outside a generous FOV margin
 * (used to skip drawing outlines that would dominate off-screen).
 */
export function projectPoint(
  target: LatLon,
  heightM: number,
  inputs: ProjectInputs,
): ScreenPoint {
  const { observer, headingDeg, pitchDeg, fovDeg, viewportWidth, viewportHeight } = inputs;
  const bearing = initialBearingDeg(observer, target);
  const d = Math.max(distanceM(observer, target), 1);
  const delta = wrap180(bearing - headingDeg);
  const elev = elevationAngleDeg(heightM, d);
  const verticalFovDeg = fovDeg * (viewportHeight / Math.max(viewportWidth, 1));
  const xNorm = 0.5 + delta / fovDeg;
  const yNorm = 0.5 - (elev - pitchDeg) / verticalFovDeg;
  return {
    x: xNorm * viewportWidth,
    y: yNorm * viewportHeight,
  };
}

/**
 * Extrude a footprint ring into screen-space bottom (ground) + top (roof) polygons.
 * Returns undefined when the ring is too small or entirely far outside the viewport.
 */
export function projectFootprintOutline(
  footprint: FootprintRing,
  heightM: number,
  inputs: ProjectInputs,
): BuildingOutline | undefined {
  if (!footprint || footprint.length < 3) return undefined;

  const bottom: ScreenPoint[] = [];
  const top: ScreenPoint[] = [];
  let anyOnScreen = false;
  const marginX = inputs.viewportWidth * 0.35;
  const marginY = inputs.viewportHeight * 0.35;

  for (const [lat, lon] of footprint) {
    const ground = projectPoint({ lat, lon }, 0, inputs);
    const roof = projectPoint({ lat, lon }, heightM, inputs);
    bottom.push(ground);
    top.push(roof);
    if (
      ground.x >= -marginX &&
      ground.x <= inputs.viewportWidth + marginX &&
      ground.y >= -marginY &&
      ground.y <= inputs.viewportHeight + marginY
    ) {
      anyOnScreen = true;
    }
    if (
      roof.x >= -marginX &&
      roof.x <= inputs.viewportWidth + marginX &&
      roof.y >= -marginY &&
      roof.y <= inputs.viewportHeight + marginY
    ) {
      anyOnScreen = true;
    }
  }

  if (!anyOnScreen) return undefined;
  return { bottom, top };
}
