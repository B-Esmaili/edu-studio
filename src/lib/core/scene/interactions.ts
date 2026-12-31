// Interaction models and session logic (INTERACT-001/002/003).
// Parameters are the single bridge between user input and the scene. Viewer
// state (overrides, hidden nodes) is session state and never written to the
// document.

import type {
	InteractionAction,
	InteractionSpec,
	LocalizedText,
	ParameterDef,
	SceneDocument,
	Vec3
} from '../ir/types.ts';
import { compileExpression } from '../expr/index.ts';
import { evaluateExpression } from '../expr/evaluate.ts';
import type { EvalEnv } from '../expr/evaluate.ts';
import {
	dragParameterValue,
	resolveParametersFromDefinitions,
	sanitizeParameterOverrides,
	sanitizeParameterValue
} from './parameters.ts';

export type ControlKind = 'slider' | 'number' | 'toggle' | 'select' | 'vec3' | 'color' | 'button';

export interface ControlModel {
	/** Parameter id for parameter controls, interaction id for action buttons. */
	id: string;
	kind: ControlKind;
	label: LocalizedText;
	parameter?: ParameterDef;
	interaction?: InteractionSpec;
	min?: number;
	max?: number;
	step?: number;
}

const PARAMETER_CONTROLS: ReadonlySet<string> = new Set(['slider', 'toggle', 'select']);

function naturalControlKind(parameter: ParameterDef): ControlKind {
	if (parameter.type === 'boolean') return 'toggle';
	if (parameter.type === 'enum') return 'select';
	if (parameter.type === 'vec3') return 'vec3';
	if (parameter.type === 'color') return 'color';
	return parameter.min !== undefined && parameter.max !== undefined ? 'slider' : 'number';
}

/**
 * Build the DOM control list from doc.parameters + doc.interactions.
 * Each parameter gets one control (an explicit slider/toggle/select interaction
 * for that parameter supplies its label and id; otherwise the parameter label
 * is used). Buttons come from `button` interactions. `drag`, `click` and
 * `hover` interactions stay on the scene canvas.
 */
export function buildControls(document: Pick<SceneDocument, 'parameters' | 'interactions'>): ControlModel[] {
	const controls: ControlModel[] = [];
	const usedInteractions = new Set<string>();
	for (const parameter of document.parameters) {
		const interaction = document.interactions.find(
			(item) =>
				item.parameter === parameter.id &&
				PARAMETER_CONTROLS.has(item.control) &&
				!usedInteractions.has(item.id)
		);
		if (interaction) usedInteractions.add(interaction.id);
		const kind =
			interaction?.control === 'slider' && parameter.type === 'number'
				? 'slider'
				: interaction?.control === 'toggle' && parameter.type === 'boolean'
					? 'toggle'
					: interaction?.control === 'select' && parameter.type === 'enum'
						? 'select'
						: naturalControlKind(parameter);
		controls.push({
			id: parameter.id,
			kind,
			label: interaction?.label ?? parameter.label,
			parameter,
			...(interaction ? { interaction } : {}),
			...(parameter.type === 'number' && parameter.min !== undefined ? { min: parameter.min } : {}),
			...(parameter.type === 'number' && parameter.max !== undefined ? { max: parameter.max } : {}),
			...(parameter.type === 'number' && parameter.step !== undefined ? { step: parameter.step } : {})
		});
	}
	for (const interaction of document.interactions) {
		if (interaction.control !== 'button' || usedInteractions.has(interaction.id)) continue;
		controls.push({
			id: interaction.id,
			kind: 'button',
			label: interaction.label ?? { localized: {} },
			interaction
		});
	}
	return controls;
}

/** First pointer interaction (`drag`, `click`, `hover`) that targets a node. */
export function findPointerInteraction(
	document: Pick<SceneDocument, 'interactions'>,
	nodeId: string,
	controls: ReadonlyArray<'drag' | 'click' | 'hover'> = ['drag', 'click', 'hover']
): InteractionSpec | undefined {
	return document.interactions.find(
		(item) =>
			item.target === nodeId &&
			(controls as readonly string[]).includes(item.control)
	);
}

export type PointerControl = 'drag' | 'click' | 'hover';

/** Pointer-level interactions (`drag`, `click`, `hover`) that target a node, in document order. */
export function pointerInteractions(
	document: Pick<SceneDocument, 'interactions'>
): InteractionSpec[] {
	return document.interactions.filter(
		(item) =>
			item.target !== undefined &&
			(item.control === 'drag' || item.control === 'click' || item.control === 'hover')
	);
}

/** Highest-priority pointer control for a node: drag, then click, then hover. */
export function pointerControlFor(
	document: Pick<SceneDocument, 'interactions'>,
	nodeId: string
): PointerControl | null {
	for (const control of ['drag', 'click', 'hover'] as const) {
		if (document.interactions.some((item) => item.target === nodeId && item.control === control)) {
			return control;
		}
	}
	return null;
}

/** Node ids that pointer interactions target, for binder raycast filtering. */
export function pointerTargetIds(
	document: Pick<SceneDocument, 'interactions'>
): string[] {
	const ids = new Set<string>();
	for (const interaction of document.interactions) {
		if (
			interaction.target !== undefined &&
			(interaction.control === 'drag' ||
				interaction.control === 'click' ||
				interaction.control === 'hover')
		) {
			ids.add(interaction.target);
		}
	}
	return [...ids].sort();
}

// ---------------------------------------------------------------------------
// Session state and actions
// ---------------------------------------------------------------------------

export interface InteractionSessionState {
	/** Viewer parameter overrides (sanitized, never written to the document). */
	overrides: Record<string, unknown>;
	/** Node ids hidden by toggleVisibility actions. */
	hiddenNodes: string[];
}

export interface InteractionEffect {
	kind: 'play' | 'pause' | 'seek' | 'resetSimulation';
	time?: number;
	sim?: string;
}

export interface InteractionContext {
	time?: number;
	duration?: number;
	functionLookup?: EvalEnv['functionLookup'];
}

export function createInteractionSession(): InteractionSessionState {
	return { overrides: {}, hiddenNodes: [] };
}

/** Set one viewer parameter override; unknown parameters are ignored. */
export function setSessionParameter(
	document: Pick<SceneDocument, 'parameters'>,
	state: InteractionSessionState,
	parameterId: string,
	value: unknown
): InteractionSessionState {
	const def = document.parameters.find((parameter) => parameter.id === parameterId);
	if (!def) return state;
	return {
		...state,
		overrides: {
			...state.overrides,
			[parameterId]: sanitizeParameterValue(def, value)
		}
	};
}

/** Toggle one viewer visibility flag. */
export function toggleSessionVisibility(
	state: InteractionSessionState,
	nodeId: string
): InteractionSessionState {
	const hidden = state.hiddenNodes.includes(nodeId)
		? state.hiddenNodes.filter((id) => id !== nodeId)
		: [...state.hiddenNodes, nodeId];
	return { ...state, hiddenNodes: hidden };
}

/** Sanitized full parameter map for evaluation from a session. */
export function sessionParameters(
	document: Pick<SceneDocument, 'parameters'>,
	state: InteractionSessionState
): Record<string, unknown> {
	const defaults = resolveParametersFromDefinitions(document.parameters);
	const overrides = sanitizeParameterOverrides(document.parameters, state.overrides);
	return { ...defaults, ...overrides };
}

function seekTime(
	action: Extract<InteractionAction, { action: 'seek' }>,
	params: Record<string, unknown>,
	context: InteractionContext
): number {
	let value: unknown = action.time;
	if (typeof action.time === 'object' && action.time !== null && '$expr' in action.time) {
		const compiled = compileExpression(action.time.$expr);
		value = compiled.ast
			? evaluateExpression(compiled.ast, {
					params,
					time: context.time ?? 0,
					duration: context.duration ?? 0,
					...(context.functionLookup ? { functionLookup: context.functionLookup } : {})
				})
			: 0;
	}
	const time = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
	if (context.duration !== undefined && context.duration > 0) {
		return Math.min(context.duration, time);
	}
	return time;
}

/**
 * Apply one interaction action to a session. Pure: returns the next session
 * plus an optional runtime effect (play, pause, seek, simulation reset).
 */
export function applyInteractionAction(
	document: Pick<SceneDocument, 'parameters' | 'nodes'>,
	state: InteractionSessionState,
	action: InteractionAction,
	context: InteractionContext = {}
): { state: InteractionSessionState; effect?: InteractionEffect } {
	switch (action.action) {
		case 'setParameter': {
			const next = setSessionParameter(document, state, action.parameter, action.value);
			return next === state ? { state } : { state: next };
		}
		case 'toggleVisibility':
			return { state: toggleSessionVisibility(state, action.node) };
		case 'resetSimulation':
			return {
				state,
				effect: { kind: 'resetSimulation', ...(action.sim !== undefined ? { sim: action.sim } : {}) }
			};
		case 'play':
			return { state, effect: { kind: 'play' } };
		case 'pause':
			return { state, effect: { kind: 'pause' } };
		case 'seek': {
			const params = sessionParameters(document, state);
			return { state, effect: { kind: 'seek', time: seekTime(action, params, context) } };
		}
		default:
			return { state };
	}
}

/** Apply a list of actions in order; the last effect wins. */
export function applyInteractionActions(
	document: Pick<SceneDocument, 'parameters' | 'nodes'>,
	state: InteractionSessionState,
	actions: readonly InteractionAction[] | undefined,
	context: InteractionContext = {}
): { state: InteractionSessionState; effects: InteractionEffect[] } {
	let next = state;
	const effects: InteractionEffect[] = [];
	for (const action of actions ?? []) {
		const result = applyInteractionAction(document, next, action, context);
		next = result.state;
		if (result.effect) effects.push(result.effect);
	}
	return { state: next, effects };
}

/** Update a parameter from a world-space drag delta on a drag plane. */
export function dragSessionParameter(
	document: Pick<SceneDocument, 'parameters'>,
	state: InteractionSessionState,
	parameterId: string,
	delta: Vec3
): InteractionSessionState {
	const def = document.parameters.find((parameter) => parameter.id === parameterId);
	if (!def) return state;
	const current = Object.prototype.hasOwnProperty.call(state.overrides, parameterId)
		? state.overrides[parameterId]
		: def.default;
	const next = dragParameterValue(def, current, delta);
	return {
		...state,
		overrides: sanitizeParameterOverrides(document.parameters, {
			...state.overrides,
			[parameterId]: next
		})
	};
}
