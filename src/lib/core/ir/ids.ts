// Base identifier patterns and value aliases for the scene IR.
// See docs/architecture/README.md section 6.2.

/** Author-stable node / animation / parameter identifiers (letters, digits, _ and -). */
export const SCENE_ID_PATTERN = /^[a-z][a-zA-Z0-9_-]{0,47}$/;

/** Module namespaced type ids, e.g. "core.text", "math.vector", "primitive.arrow". */
export const NODE_TYPE_ID_PATTERN = /^[a-z][a-z0-9]*\.[a-zA-Z][a-zA-Z0-9]*$/;

/** Module ids are lowercase, no dots. */
export const MODULE_ID_PATTERN = /^[a-z][a-z0-9]*$/;

/** sRGB hex color: "#rrggbb" or "#rrggbbaa". */
export const COLOR_PATTERN = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

/** Locale tags such as "en", "fa", "fa-IR". */
export const LOCALE_CODE_PATTERN = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** Local asset paths only. No remote URLs and no protocol-relative URLs. */
export const ASSET_URL_PATTERN = /^\/(?!\/)[^\s]*$/;

export type SceneId = string;
export type NodeTypeId = string;
export type LocaleCode = string;
export type Color = string;
export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type TextDirection = 'auto' | 'ltr' | 'rtl';
export type Space = 'world' | 'screen';
