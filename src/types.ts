/** Closed ring of [lat, lon] vertices describing a building footprint. */
export type FootprintRing = [number, number][];

export interface Building {
  id: string;
  name: string;
  lat: number;
  lon: number;
  heightM: number;
  floors?: number;
  yearCompleted?: number;
  architect?: string;
  style?: string;
  fact?: string;
  description?: string;
  wikipediaUrl?: string;
  prominence: number;
  imageUrl?: string;
  /** OSM way footprint used to draw the AR outline. Optional for curated-only entries. */
  footprint?: FootprintRing;
}

/** Screen-space extruded building outline (ground ring + roof ring). */
export interface BuildingOutline {
  bottom: { x: number; y: number }[];
  top: { x: number; y: number }[];
}

export interface GeoPosition {
  lat: number;
  lon: number;
  accuracyM: number;
}

export interface Orientation {
  heading: number;
  pitch: number;
  confidence: 'high' | 'medium' | 'low';
  available: boolean;
}

export interface MatchLabel {
  building: Building;
  bearing: number;
  distanceM: number;
  elevationAngle: number;
  deltaFromHeading: number;
  x: number;
  y: number;
  score: number;
  /** Projected extruded footprint; absent when the building has no OSM geometry. */
  outline?: BuildingOutline;
}
