import { MIXAMO_PROFILE, type RigProfile } from "./rig/mixamoRig";
import { SPIDER_PROFILE } from "./rig/profiles";
import { HUMAN_FINGERS } from "./human/buildHuman";

export type HeroId = "spiderman" | "ironman" | "human";

export type HeroDef = {
  id: HeroId;
  name: string;
  tagline: string;
  accent: string;
  /** GLB url, or "procedural:human" for the hero built in code. */
  model: string;
  /** A baked face texture for the head and the matching skin colour for the body (RPM avatars). */
  face?: { map: string; skin: string };
  profile: RigProfile;
  height: number;
  powers: string[];
  controls: [string, string][];
};

const COMMON: [string, string][] = [
  ["WASD", "Move"],
  ["T", "Suit selector: suit up, change suit or take it off"],
  ["Mouse", "Look (click to lock the cursor)"],
  ["F", "Drive a car / ride a bike"],
  ["Driving", "Space handbrake drift · Shift boost (wheelie on a bike) · H horn"],
  ["E", "Open the nearby portfolio district"],
  ["Q", "Signature stunt (cinematic slow-mo)"],
  ["V", "Slow motion"],
  ["Wheel", "Zoom the camera"],
];

export const HEROES: Record<HeroId, HeroDef> = {
  spiderman: {
    id: "spiderman",
    name: "Spider-Man",
    tagline: "Swing the skyline. Every rooftop is a launch pad.",
    accent: "#ff3b3b",
    model: "/dev-assets/heroes/spiderman.glb",
    profile: SPIDER_PROFILE,
    height: 1.8,
    powers: ["Web-swinging between buildings", "Acrobatic flips and three-point landings", "Wall-crawling up any tower", "Web-zip to any point"],
    controls: [["Space", "Jump · hold in the air to web-swing"], ["Click", "Web-zip to the reticle"], ["Shift", "Sprint"], ["W at a wall", "Climb"], ...COMMON],
  },
  ironman: {
    id: "ironman",
    name: "Iron Man",
    tagline: "Mach speed over the city. Repulsors hot.",
    accent: "#ffb020",
    model: "/dev-assets/heroes/ironman.glb",
    profile: MIXAMO_PROFILE,
    height: 1.95,
    powers: ["Full flight with afterburner boost", "Repulsor blasts", "Unibeam", "Ram through anything: harder the faster you fly"],
    controls: [["Space / Ctrl", "Fly up / down (Space on the ground takes off)"], ["Shift", "Afterburner"], ["Click", "Repulsor blast"], ["Right-click", "Unibeam"], ...COMMON],
  },
  human: {
    id: "human",
    name: "Kamalan",
    tagline: "No powers. Just style, parkour and the fastest ride in the city.",
    accent: "#38bdf8",
    model: "/models/kamalan.glb",
    // The face and skin baked from Kamalan's portrait (scripts/face/bake_face.py).
    face: { map: "/models/kamalan-face.jpg", skin: "#d8a07c" },
    profile: { ...MIXAMO_PROFILE, fingers: HUMAN_FINGERS },
    height: 1.78,
    powers: ["Signature moves: the 'this' hand, hair flick, shades adjust", "Parkour vaults and dodge rolls", "Swagger walk, hands in pockets", "Steals the show behind any wheel"],
    controls: [["Space", "Jump · vault"], ["Shift", "Sprint"], ["Click", "Signature move"], ["Right-click", "Dodge roll"], ...COMMON],
  },
};

export const HERO_ORDER: HeroId[] = ["spiderman", "ironman", "human"];
