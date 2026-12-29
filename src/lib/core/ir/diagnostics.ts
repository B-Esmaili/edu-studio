// Diagnostic catalog: stable codes, default severity and i18n message keys.
// See docs/architecture/README.md sections 6.11 and Appendix A.
// Messages live in core/i18n catalogs under "diag.<CODE>".

export type Severity = 'error' | 'warning' | 'info';

/**
 * Every diagnostic code with its default severity. The keys of this object are
 * the source of truth for DiagnosticCode.
 */
const CODE_SEVERITIES = {
	// IR / document
	IR_SCHEMA: 'error',
	IR_VERSION_UNSUPPORTED: 'error',
	IR_ID_DUPLICATE: 'error',
	IR_ID_INVALID: 'error',
	IR_REF_MISSING: 'error',
	IR_TREE_CYCLE: 'error',
	IR_FIELD_REQUIRED: 'error',

	// Modules and node types
	MODULE_MISSING: 'error',
	MODULE_VERSION: 'error',
	MODULE_CONFLICT: 'error',
	MODULE_CYCLE: 'error',
	NODE_TYPE_UNKNOWN: 'error',
	NODE_TYPE_UNKNOWN_PROP: 'error',
	NODE_CONTAINER_INVALID: 'error',

	// Expressions
	EXPR_SYNTAX: 'error',
	EXPR_TYPE: 'error',
	EXPR_LIMIT: 'error',
	EXPR_UNKNOWN_FUNCTION: 'error',
	EXPR_UNKNOWN_REF: 'error',
	EXPR_CYCLE: 'error',
	EXPR_DOMAIN: 'error',

	// Text and math
	TEXT_FONT_NOT_LOADED: 'error',
	TEXT_GLYPH_MISSING: 'error',
	TEXT_LOCALE_FALLBACK: 'warning',
	TEXT_OVERFLOW: 'warning',
	TEXT_DIR_LANG_MISMATCH: 'warning',
	MATH_PARSE: 'error',
	MATH_UNSUPPORTED_CONSTRUCT: 'warning',
	MATH_BACKEND_UNAVAILABLE: 'error',

	// Animation
	ANIM_TARGET_MISSING: 'error',
	ANIM_TARGET_INVALID: 'error',
	ANIM_PROPERTY_UNKNOWN: 'error',
	ANIM_PROPERTY_WRITE_CONFLICT: 'warning',
	ANIM_BAD_RANGE: 'error',
	ANIM_GROUP_CYCLE: 'error',
	ANIM_MORPH_INCOMPATIBLE: 'error',

	// Simulation and interaction
	SIM_TYPE_UNKNOWN: 'error',
	SIM_PARAM_INVALID: 'error',
	SIM_BUDGET_EXCEEDED: 'warning',
	SIM_OUTPUT_UNKNOWN: 'error',
	INT_PARAM_UNKNOWN: 'error',
	INT_PARAM_RANGE: 'error',
	INT_PARAM_TYPE: 'error',
	INT_TARGET_MISSING: 'error',

	// Geometry
	GEOM_DEGENERATE: 'error',
	GEOM_SELF_INTERSECTION: 'warning',
	GEOM_SAMPLE_JUMP: 'warning',
	GEOM_REF_MISSING: 'error',

	// Patch engine
	PATCH_BASE_REVISION_STALE: 'error',
	PATCH_OP_INVALID: 'error',
	PATCH_TARGET_MISSING: 'error',
	PATCH_LIMIT_EXCEEDED: 'error',
	PATCH_CASCADE_REMOVED: 'info',

	// Limits, presentation, camera
	LIMIT_NODES: 'error',
	LIMIT_GLYPHS: 'error',
	LIMIT_TRIANGLES: 'error',
	LIMIT_VERTICES: 'error',
	LIMIT_ANIMATIONS: 'error',
	PRES_CONTRAST: 'warning',
	CAM_MULTIPLE_ACTIVE: 'error',
	MATH_AXES_STEP: 'error',

	// Runtime and tools
	RENDER_ITEM_FAILED: 'warning',
	PREVIEW_FAILED: 'error',
	EXPORT_PREFLIGHT_FAILED: 'error',
	AI_TURN_BUDGET: 'warning'
} as const satisfies Record<string, Severity>;

export type DiagnosticCode = keyof typeof CODE_SEVERITIES;

export interface DiagnosticSpec {
	severity: Severity;
	messageKey: `diag.${DiagnosticCode}`;
}

/** Full catalog: code -> { severity, messageKey }. */
export const DIAGNOSTIC_CODES = Object.fromEntries(
	Object.entries(CODE_SEVERITIES).map(([code, severity]) => [
		code,
		{ severity, messageKey: `diag.${code}` }
	])
) as Record<DiagnosticCode, DiagnosticSpec>;

export const DIAGNOSTIC_CODE_LIST = Object.keys(CODE_SEVERITIES) as DiagnosticCode[];

export type DiagnosticParamValue = string | number;

/** A validation or runtime diagnostic. Localized through messageKey + params. */
export interface Diagnostic {
	code: DiagnosticCode;
	severity: Severity;
	messageKey: `diag.${DiagnosticCode}`;
	params?: Record<string, DiagnosticParamValue>;
	/** Machine path into the document, e.g. "nodes/2/props/end". */
	path?: string;
	nodeId?: string;
	animationId?: string;
	/** Short English hint for the AI. */
	hint?: string;
	/** Optional repair operation proposed to the AI (never auto-applied). */
	suggestion?: unknown;
}

export interface ValidationStats {
	nodes: number;
	derivedNodes: number;
	glyphs: number;
	animations: number;
	estTriangles: number;
}

export interface ValidationResult {
	ok: boolean;
	issues: Diagnostic[];
	stats: ValidationStats;
}

/** Build a diagnostic from the catalog, using the default severity unless given. */
export function createDiagnostic(
	code: DiagnosticCode,
	fields: Omit<Partial<Diagnostic>, 'code' | 'messageKey'> = {}
): Diagnostic {
	const spec = DIAGNOSTIC_CODES[code];
	const { severity, ...rest } = fields;
	return {
		code,
		severity: severity ?? spec.severity,
		messageKey: spec.messageKey,
		...rest
	};
}
