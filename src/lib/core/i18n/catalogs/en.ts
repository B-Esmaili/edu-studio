// English message catalog. Keys are typed; fa.ts must provide every key with
// the same {placeholders}. Diagnostic keys are "diag.<CODE>".

const en = {
	// IR / document
	'diag.IR_SCHEMA': 'The scene does not match the scene schema at {path}.',
	'diag.IR_VERSION_UNSUPPORTED':
		'Scene format version {version} is not supported. The maximum supported version is {max}.',
	'diag.IR_ID_DUPLICATE': 'ID "{id}" is used more than once.',
	'diag.IR_ID_INVALID':
		'ID "{id}" is not valid. Start with a lowercase letter and use only letters, digits, underscores or hyphens.',
	'diag.IR_REF_MISSING': 'Reference "{id}" was not found.',
	'diag.IR_TREE_CYCLE': 'Node "{id}" contains itself.',
	'diag.IR_FIELD_REQUIRED': 'The field {path} is required.',

	// Modules and node types
	'diag.MODULE_MISSING': 'Module "{module}" is required but is not registered.',
	'diag.MODULE_VERSION':
		'Module "{module}" needs version {required}, but version {installed} is installed.',
	'diag.MODULE_CONFLICT': 'Module "{module}" conflicts with "{other}" on {name}.',
	'diag.MODULE_CYCLE': 'Module dependency cycle: {cycle}.',
	'diag.NODE_TYPE_UNKNOWN':
		'Node type "{type}" is not available. Did you mean "{suggestion}"?',
	'diag.NODE_TYPE_UNKNOWN_PROP':
		'Node "{id}" of type "{type}" does not accept the property {path}.',
	'diag.NODE_CONTAINER_INVALID': 'Node "{id}" of type "{type}" cannot have children.',

	// Expressions
	'diag.EXPR_SYNTAX': 'Expression syntax error at position {position}: {detail}',
	'diag.EXPR_TYPE':
		'Expression at {path} returns {actual}, but {expected} is required.',
	'diag.EXPR_LIMIT': 'Expression at {path} exceeds the limit of {limit}.',
	'diag.EXPR_UNKNOWN_FUNCTION': 'Unknown function "{name}".',
	'diag.EXPR_UNKNOWN_REF': 'Unknown reference "{name}" in expression.',
	'diag.EXPR_CYCLE': 'Expressions form a cycle: {cycle}.',
	'diag.EXPR_DOMAIN': 'Function "{name}" received a value outside its domain.',

	// Text and math
	'diag.TEXT_FONT_NOT_LOADED': 'Font "{font}" is not loaded.',
	'diag.TEXT_GLYPH_MISSING':
		'Font "{font}" has no glyph for "{char}" at index {index}.',
	'diag.TEXT_LOCALE_FALLBACK':
		'Text has no "{locale}" version. Using "{fallback}".',
	'diag.TEXT_OVERFLOW': 'Text in {path} is wider than its box (width {width}).',
	'diag.TEXT_DIR_LANG_MISMATCH':
		'Text direction "{dir}" does not match language "{lang}".',
	'diag.MATH_PARSE': 'Math source could not be parsed: {detail}',
	'diag.MATH_UNSUPPORTED_CONSTRUCT': 'The math backend does not support {construct}.',
	'diag.MATH_BACKEND_UNAVAILABLE': 'Math backend "{backend}" is not available.',

	// Animation
	'diag.ANIM_TARGET_MISSING':
		'Animation "{id}" targets "{target}", which does not exist.',
	'diag.ANIM_TARGET_INVALID':
		'Animation "{id}" cannot target "{target}" of type "{type}".',
	'diag.ANIM_PROPERTY_UNKNOWN':
		'Node "{target}" has no animatable property {property}.',
	'diag.ANIM_PROPERTY_WRITE_CONFLICT':
		'Animations "{a}" and "{b}" both change {property} of "{target}" at the same time.',
	'diag.ANIM_BAD_RANGE':
		'Animation "{id}" has an invalid time range (start {start}, duration {duration}).',
	'diag.ANIM_GROUP_CYCLE': 'Animation group "{id}" contains itself.',
	'diag.ANIM_MORPH_INCOMPATIBLE':
		'Morph target for "{id}" does not match the source geometry.',

	// Simulation and interaction
	'diag.SIM_TYPE_UNKNOWN': 'Simulation type "{type}" is not available.',
	'diag.SIM_PARAM_INVALID':
		'Simulation "{id}" has an invalid value for parameter "{name}".',
	'diag.SIM_BUDGET_EXCEEDED': 'Simulation "{id}" reached the step limit {limit}.',
	'diag.SIM_OUTPUT_UNKNOWN': 'Simulation "{id}" has no output {path}.',
	'diag.INT_PARAM_UNKNOWN':
		'Interaction "{id}" uses unknown parameter "{name}".',
	'diag.INT_PARAM_RANGE':
		'Default value of parameter "{name}" is outside its range.',
	'diag.INT_TARGET_MISSING':
		'Interaction "{id}" targets "{target}", which does not exist.',

	// Geometry
	'diag.GEOM_DEGENERATE': 'Geometry "{id}" is degenerate at {path}.',
	'diag.GEOM_SELF_INTERSECTION':
		'Geometry "{id}" intersects itself; the result may be wrong.',
	'diag.GEOM_SAMPLE_JUMP':
		'Curve "{id}" jumps in value near x = {x}. Split it or narrow the range.',
	'diag.GEOM_REF_MISSING': 'Geometry definition "{id}" was not found.',

	// Patch engine
	'diag.PATCH_BASE_REVISION_STALE':
		'The patch expects revision {expected}, but the scene is at {actual}.',
	'diag.PATCH_OP_INVALID': 'Patch operation {index} is invalid: {detail}',
	'diag.PATCH_TARGET_MISSING':
		'Patch operation {index} points to missing "{id}".',
	'diag.PATCH_LIMIT_EXCEEDED':
		'The patch has {count} operations; the limit is {limit}.',
	'diag.PATCH_CASCADE_REMOVED': 'Removing "{id}" also removed: {items}.',

	// Limits, presentation, camera
	'diag.LIMIT_NODES': 'Scene has {count} nodes; the limit is {limit}.',
	'diag.LIMIT_GLYPHS': 'Scene has {count} glyphs; the limit is {limit}.',
	'diag.LIMIT_TRIANGLES': 'Scene needs {count} triangles; the limit is {limit}.',
	'diag.LIMIT_ANIMATIONS': 'Scene has {count} animations; the limit is {limit}.',
	'diag.PRES_CONTRAST': 'Text on "{id}" has low contrast against its background.',
	'diag.CAM_MULTIPLE_ACTIVE':
		'Scene has more than one active camera ("{id}" is extra).',
	'diag.MATH_AXES_STEP': 'Axis step must be positive (got {step}).',

	// Runtime and tools
	'diag.RENDER_ITEM_FAILED': 'Could not render item "{id}": {detail}',
	'diag.PREVIEW_FAILED': 'Preview failed at time {time}: {detail}',
	'diag.EXPORT_PREFLIGHT_FAILED': 'Export cannot start: {detail}',
	'diag.AI_TURN_BUDGET': 'The assistant used its limit of {limit} tool calls.',

	// App UI (I18N-002, STUDIO-001, STUDIO-005)
	'ui.appTitle': 'Edu Studio',
	'ui.language': 'Language',
	'ui.english': 'English',
	'ui.persian': 'Persian',
	'ui.sceneTree': 'Scene tree',
	'ui.diagnostics': 'Diagnostics',
	'ui.noIssues': 'No issues',
	'ui.play': 'Play',
	'ui.pause': 'Pause',
	'ui.time': 'Time',
	'ui.duration': 'Duration',
	'ui.scrub': 'Timeline position',
	'ui.project': 'Project',
	'ui.saveFile': 'Save file',
	'ui.openFile': 'Open file',
	'ui.saveBrowser': 'Save in browser',
	'ui.loadBrowser': 'Load in browser',
	'ui.savedFile': 'Scene file saved.',
	'ui.loadedFile': 'Scene loaded from file.',
	'ui.savedBrowser': 'Scene saved in this browser.',
	'ui.loadedBrowser': 'Scene loaded from this browser.',
	'ui.noSavedScene': 'No saved scene in this browser.',
	'ui.loadFailed': 'The scene could not be loaded.',
	'ui.saveFailed': 'The scene could not be saved.',
	'ui.revision': 'Revision {n}',
	'ui.nodeCount': '{count} nodes',

	// Studio assistant panel (P3)
	'ui.assistant': 'Assistant',
	'ui.aiPrompt': 'Describe the scene you want',
	'ui.aiPromptPlaceholder': 'Example: a sphere, an arrow vector and a label',
	'ui.aiRun': 'Run assistant',
	'ui.aiCancel': 'Cancel',
	'ui.aiRunning': 'The assistant is working…',
	'ui.aiDone': 'The assistant finished.',
	'ui.aiCancelled': 'The assistant was cancelled.',
	'ui.aiStopped': 'The assistant stopped: {reason}',
	'ui.aiFailed': 'The assistant request failed: {detail}',
	'ui.aiNoProvider': 'No AI provider is configured. Set AI_API_KEY in the server environment.',
	'ui.aiReply': 'Reply',
	'ui.aiToolLog': 'Tool calls',
	'ui.aiToolOk': 'ok',
	'ui.aiToolFailed': 'failed',
	'ui.aiPreview': 'Preview image',
	'ui.aiPreviewAlt': 'Rendered preview from the assistant'
} as const;

export type MessageKey = keyof typeof en;
export default en;
