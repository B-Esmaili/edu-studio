// Scene format version and migration entry points (section 6.13).

export const SCENE_FORMAT = 'edu-scene';

/** Current IR version accepted by this build. */
export const CURRENT_IR_VERSION = 1 as const;

export type IrVersion = typeof CURRENT_IR_VERSION;
