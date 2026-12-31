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
	'diag.INT_PARAM_TYPE':
		'Interaction "{id}" ({control}) needs parameter "{name}" of type {type}; found {actual}.',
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
	'diag.LIMIT_VERTICES': 'Geometry "{id}" has {count} vertices; the limit for one spec is {limit}.',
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

	// App shell and studio
	'app.title': 'edu-studio',
	'app.loadingFonts': 'Loading fonts…',
	'app.fontError': 'Fonts could not be loaded: {detail}',
	'studio.language': 'Language',
	'studio.contentLanguage': 'Content language',
	'studio.play': 'Play',
	'studio.pause': 'Pause',
	'studio.restart': 'Restart',
	'studio.speed': 'Speed',
	'studio.loopNone': 'Once',
	'studio.loop': 'Loop',
	'studio.loopReverse': 'Ping-pong',
	'studio.reverse': 'Play backward',
	'studio.forward': 'Play forward',
	'studio.time': 'Time {time} s',
	'studio.controls': 'Controls',
	'studio.noControls': 'This scene has no controls.',
	'studio.axisX': 'X',
	'studio.axisY': 'Y',
	'studio.axisZ': 'Z',
	'studio.revision': 'Revision {revision}',
	'studio.sceneTree': 'Scene tree',
	'studio.diagnostics': 'Diagnostics',
	'studio.noDiagnostics': 'No diagnostics.',
	'studio.compileFailed': 'The scene could not be compiled. See the diagnostics list.',
	'studio.noScene': 'The scene has no nodes.',
	'studio.save': 'Save JSON',
	'studio.load': 'Load JSON',
	'studio.examples': 'Examples',
	'studio.chooseExample': 'Choose an example…',
	'studio.hintDrag': 'Drag the highlighted object on the canvas.',
	'studio.hintClick': 'Click the highlighted object on the canvas.',
	'studio.hintHover': 'Hover over the highlighted object on the canvas.',
	'studio.hintDragClick': 'Drag or click the highlighted objects on the canvas.',
	'studio.hintPointer': 'The highlighted objects on the canvas react to the pointer.',
	'studio.hintDragTarget': 'Drag to change {label}',
	'studio.hintClickTarget': 'Click: {label}',
	'studio.hintHoverTarget': 'Hover: {label}',
	'studio.loadError': 'The file is not a valid scene: {detail}',
	'studio.aiTitle': 'AI assistant',
	'studio.aiPromptPlaceholder': 'Describe the scene you want…',
	'studio.aiSend': 'Send',
	'studio.aiStop': 'Stop',
	'studio.aiEmptyPrompt': 'Write a prompt first.',
	'studio.aiNotConfigured': 'The AI provider is not configured. Set AI_API_KEY on the server.',
	'studio.aiThinking': 'Working on your scene…',
	'studio.aiPreview': 'AI preview',
	'studio.aiError': 'AI request failed: {detail}',
	'studio.missingGlyphs': 'Some characters have no glyph in the loaded fonts ({count}).',
	'studio.previewAlt': 'Scene preview',
	'export.button': 'Export video',
	'export.title': 'Export video',
	'export.preset': 'Preset',
	'export.mode': 'Format',
	'export.modeVideo': 'Video (MP4 / WebM fallback)',
	'export.modePng': 'PNG sequence (ZIP)',
	'export.modeRecorder': 'Recorder fallback',
	'export.presetStandard': 'Standard · 1080p30',
	'export.presetSmooth': 'Smooth · 1080p60',
	'export.presetCinema': 'Cinema · 1080p24',
	'export.presetQhd': 'QHD · 1440p30',
	'export.presetQhd60': 'QHD · 1440p60',
	'export.summary': '{width}×{height} · {fps} fps · {frames} frames · {duration} s',
	'export.preflightChecking': 'Checking export support…',
	'export.ready': 'Ready to export.',
	'export.start': 'Start export',
	'export.cancel': 'Cancel',
	'export.close': 'Close',
	'export.progress': 'Exporting frame {frame} of {total} ({percent}%)',
	'export.finalizing': 'Finalizing video…',
	'export.retrying': 'Export failed on attempt {attempt}. Retrying from frame 0…',
	'export.recording': 'Recording in real time…',
	'export.done': 'Export complete: {frames} frames, {duration} s, {codec}, {size} KB.',
	'export.donePng': 'Export complete: {frames} PNG frames in a ZIP archive ({size} KB).',
	'export.cancelled': 'Export cancelled.',
	'export.failed': 'Export failed: {detail}',
	'export.download': 'Download file',
	'export.errorNoFrames': 'The scene has no frames to export.',
	'export.errorCanvas': 'Canvas 2D is not available in this browser.',
	'export.errorBrowser': 'This browser does not support this export mode.',
	'export.errorCodec': 'No supported video encoder was found (H.264 MP4 or VP9 WebM).',
	'export.errorScene': 'Fix the scene errors before export ({count}).',
	'export.errorGlyphs': 'Export blocked: {count} character(s) have no glyph in the loaded fonts.',
	'export.warnLong': 'This export is longer than {minutes} minute(s). It may use a lot of memory.'
} as const;

export type MessageKey = keyof typeof en;
export default en;
