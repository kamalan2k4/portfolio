import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { destinations } from "@/content/destinations";
import { cityPlacement } from "./CityDistricts";
import { avenueLines, BLOCK_X, BLOCK_Z, blockKind, buildings, collide, ISLAND_X, ISLAND_Z, LANDMARK_TIERS, LANDMARKS, nearbyBuildings, parkingSpots, raycastBuildings, squareFronts, streetLines, surfaceBelow, TS_TOWER, waterTowers } from "./layout";
import { cars, hitCars, hitCarsAlong, lanesInRoads, TRAFFIC_COUNT, wreck } from "../vehicles";

const inside = (x: number, z: number) => buildings.some((b) => b.bottom === 0 && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);

describe("Manhattan layout", () => {
  it("generates a dense two-peak skyline with landmarks and water towers", () => {
    expect(buildings.length).toBeGreaterThan(250);
    expect(Math.max(...buildings.map((b) => b.top))).toBeGreaterThan(200);
    expect(waterTowers.length).toBeGreaterThan(30);
    for (const id of Object.keys(LANDMARKS)) expect(buildings.some((b) => b.landmark === id)).toBe(true);
    for (const b of buildings) {
      expect(b.maxX).toBeGreaterThan(b.minX);
      expect(b.top).toBeGreaterThan(b.bottom);
      expect(Math.abs(b.minX)).toBeLessThan(ISLAND_X);
      expect(Math.abs(b.minZ)).toBeLessThan(ISLAND_Z);
    }
  });

  it("uses long east–west blocks with Central Park and Times Square kept open", () => {
    expect(BLOCK_X).toBeGreaterThan(BLOCK_Z);
    expect(blockKind(0, -5)).toBe("park");
    expect(blockKind(0, -1)).toBe("square");
    expect(inside(0, -46)).toBe(false);
    expect(inside(0, -230)).toBe(false);
  });

  it("gives sculpted landmarks collision-only tiers and lines Times Square with LED facades", () => {
    expect(buildings.filter((b) => b.landmark === "flatiron").every((b) => b.hidden)).toBe(true);
    expect(buildings.filter((b) => b.landmark === "wtc" && b.hidden).length).toBe(LANDMARK_TIERS.wtc.length - 1);
    // Stark's deck and helipad are landable.
    const pad = buildings.find((b) => b.landmark === "stark" && b.top === 155.2)!;
    expect(surfaceBelow((pad.minX + pad.maxX) / 2, (pad.minZ + pad.maxZ) / 2, 160)).toBe(155.2);
    // The screen tower stands at the square's north end, clear of the Nexus viewpoint and the steps.
    expect(buildings).toContain(TS_TOWER);
    expect(blockKind(0, -1)).toBe("square");
    expect(TS_TOWER.maxZ).toBeLessThan(cityPlacement("nexus").viewpoint[1] - 10);
    expect(squareFronts.length).toBeGreaterThan(8);
    expect(new Set(squareFronts.map((f) => f.face)).size).toBe(4);
  });

  it("keeps every district viewpoint walkable and outside its landmark", () => {
    for (const d of destinations) {
      const p = cityPlacement(d.id);
      expect(inside(...p.viewpoint), `${d.id} viewpoint`).toBe(false);
      expect(surfaceBelow(p.viewpoint[0], p.viewpoint[1], 5)).toBe(0);
    }
  });

  it("keeps avenues and streets open and cars in their lanes", () => {
    for (const x of avenueLines.slice(1, -1)) expect(inside(x, 7)).toBe(false);
    for (const z of streetLines.slice(1, -1)) expect(inside(7, z)).toBe(false);
    for (const p of parkingSpots) expect(inside(p.x, p.z)).toBe(false);
    expect(lanesInRoads()).toBe(true);
  });

  it("pushes a character out of a wall and lets it stand on a roof", () => {
    const b = buildings.find((x) => x.bottom === 0 && x.top > 30 && !x.landmark)!;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const c = collide(b.minX + 0.2, 0, cz, 0.45, 1.8);
    expect(c.hit).toBe(true);
    expect(c.x).toBeLessThanOrEqual(b.minX - 0.45 + 1e-6);
    expect(surfaceBelow(cx, cz, b.top + 0.3)).toBeGreaterThanOrEqual(b.top);
    expect(nearbyBuildings(cx, cz, 1)).toContain(b);
  });

  it("raycasts to building faces and the ground", () => {
    // A street-front facade, shot from the street in front of it.
    const b = buildings.find((x) => x.bottom === 0 && x.top > 30 && !x.landmark && !inside((x.minX + x.maxX) / 2, x.maxZ + 4))!;
    const x = (b.minX + b.maxX) / 2;
    const hit = raycastBuildings(x, 10, b.maxZ + 6, 0, 0, -1, 100)!;
    expect(hit.normal).toEqual([0, 0, 1]);
    expect(hit.point[2]).toBeCloseTo(b.maxZ, 3);
    const down = raycastBuildings(0, 50, -46, 0, -1, 0, 100)!;
    expect(down.point[1]).toBeCloseTo(0, 3);
  });
});

describe("vehicles", () => {
  it("spawns traffic (mostly yellow cabs) plus a drivable car per district", () => {
    // A hero car and a superbike parked at every district.
    expect(cars.length).toBe(TRAFFIC_COUNT + destinations.length * 2);
    expect(cars.slice(TRAFFIC_COUNT).filter((c) => c.kind === 3).length).toBe(destinations.length);
    for (const c of cars.slice(TRAFFIC_COUNT)) expect(inside(c.x, c.z)).toBe(false);
    expect(cars.slice(TRAFFIC_COUNT).every((c) => c.state === "parked")).toBe(true);
    expect(cars.slice(0, TRAFFIC_COUNT).filter((c) => c.kind === 2).length).toBeGreaterThan(TRAFFIC_COUNT * 0.5);
  });

  it("wrecks cars hit by blasts and beams, once", () => {
    const c = cars[0];
    const at = new Vector3(c.x, c.y + 0.7, c.z);
    expect(hitCars(at, 2, 10).length).toBeGreaterThanOrEqual(1);
    expect(c.state).toBe("wreck");
    expect(wreck(c, at, 10)).toBe(false);
    // A beam punches through every intact car along its path.
    const d = cars.find((k, i) => i < TRAFFIC_COUNT && k.state === "drive")!;
    const beamHits = hitCarsAlong(new Vector3(d.x - 30, d.y + 0.7, d.z), new Vector3(d.x + 30, d.y + 0.7, d.z), 1.5, 10);
    expect(beamHits.length).toBeGreaterThanOrEqual(1);
    expect(d.state).toBe("wreck");
  });
});
