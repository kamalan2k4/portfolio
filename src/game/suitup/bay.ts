import { blockCenter, LANDMARKS } from "../city/layout";

/**
 * The Stark Tower armour bay: a glass hall on the tower's deck (deck top y = 154), south of
 * the leaning crown and west of the helipad, open to the south. Five chambers in a row;
 * the Mark 85 stands in the middle one, the others are vacant.
 */
const [cx, cz] = blockCenter(...LANDMARKS.stark.block);

export const DECK_Y = 154;
export const HALL = { x: cx - 4, z: cz + 8, w: 11, d: 6.6, h: 4.4 };
export const CHAMBER_GAP = 2.1;
export const MARK_INDEX = 2;
/** Chamber floor centres (the pads are 0.18 m high). */
export const CHAMBERS = [0, 1, 2, 3, 4].map((i) => ({ x: HALL.x + (i - 2) * CHAMBER_GAP, z: HALL.z - 0.9 }));
export const MARK = CHAMBERS[MARK_INDEX];
export const PAD_H = 0.18;
export const CHAMBER_LABELS = ["VACANT", "VACANT", "MARK 85", "VACANT", "VACANT"];
/** Where the drone camera settles: in front of the open hall, at eye height. */
export const BAY_VIEW = { x: MARK.x + 1.4, y: DECK_Y + 2.1, z: HALL.z + HALL.d / 2 + 5.2 };
