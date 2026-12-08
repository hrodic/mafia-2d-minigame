// World geometry, map defaults and global movement tuning.
// Pure constants: no imports, no side effects.

export const CHUNK_SIZE = 21;
export const TILE_SIZE = 66;
export const CHUNK_PX = CHUNK_SIZE * TILE_SIZE;
// Visual storey heights. Footprints store floors in `elevation`.
// Ground floors are taller so entrances read correctly on large buildings.
export const GROUND_FLOOR_HEIGHT_PX = 24;
export const FLOOR_HEIGHT_PX = 18;

export const DEFAULT_GRID_SIZE = 15;
export const DEFAULT_TICK_DURATION = 10;

// Fixed simulation step and catch-up guard for the main loop.
export const SIM_DT = 1 / 120;
export const MAX_FRAME_DELTA = 0.25;
export const MAX_SIM_STEPS = 8;

export const MAX_PISTOL_RANGE = 600;
export const MAX_MP9_RANGE = 700;

// Brief visual damage feedback shared by every unit and the local boss.
export const HIT_FLASH_DURATION = 0.16;

export const SPRINT_MAX_DURATION = 4.0;
export const SPRINT_COOLDOWN_DURATION = 6.0;
export const SPRINT_SPEED_MULTIPLIER = 1.5;
export const OFF_AXIS_SPEED_MULTIPLIER = 0.75;
export const FORWARD_MOVE_CONE_COS = Math.cos(Math.PI / 4);
export const CAMERA_LOOK_AHEAD_DISTANCE = 480;
export const CAMERA_AIM_WEIGHT = 0.8;
export const CAMERA_MOVE_WEIGHT = 0.2;
export const CAMERA_AIM_DEADZONE_PX = 24;
export const CAMERA_AIM_FULL_DISTANCE_PX = 500;
export const CAMERA_FOLLOW_RATE = 2.2;
// Bullet body hitbox: three overlapping circles up the drawn sprite, measured in
// screen-space pixels above the unit's feet. The rank collision radius is the
// circle radius, so shots at the legs, torso and head all connect while the
// ground footprint (movement/collision) stays unchanged.
export const BULLET_BODY_LOW_OFFSET = 8;
export const BULLET_BODY_MID_OFFSET = 21;
export const BULLET_BODY_HIGH_OFFSET = 33;
export const WALK_PHASE_PER_PX = 0.12;
