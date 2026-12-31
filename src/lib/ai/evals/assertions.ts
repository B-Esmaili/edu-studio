// Deterministic eval assertions (docs section 16.6, AI-006).
//
// Assertions check only the final document, the session summary and the
// scripted tool trace. They never call a model and are locale independent.

import type { SceneDocument, SceneNode } from '../../core/ir/types.ts';
import type { AiSessionResult } from '../session.ts';

export type EvalAssertion =
	| { type: 'stopReason'; value: string }
	| { type: 'noErrorIssues' }
	| { type: 'nodeCount'; nodeType: string; min?: number; max?: number }
	| { type: 'animationForNodeType'; nodeType: string; property?: string }
	| { type: 'hasParameter'; id: string; parameterType?: string }
	| {
			type: 'hasInteraction';
			id: string;
			control?: string;
			target?: string;
			parameter?: string;
		}
	| { type: 'hasSimulation'; id: string; simulationType: string }
	| { type: 'textContains'; locale: string; value: string }
	| { type: 'toolUsed'; name: string }
	| { type: 'toolNotUsed'; name: string }
	| { type: 'maxToolCalls'; value: number }
	| { type: 'maxTurns'; value: number }
	| { type: 'issueCodeAbsent'; value: string };

export interface AssertionContext {
	result: AiSessionResult;
}

function flattenNodes(nodes: readonly SceneNode[]): SceneNode[] {
	const out: SceneNode[] = [];
	const visit = (list: readonly SceneNode[]): void => {
		for (const node of list) {
			out.push(node);
			if (node.children) visit(node.children);
		}
	};
	visit(nodes);
	return out;
}

function localizedTexts(value: unknown): string[] {
	if (typeof value === 'string') return [value];
	if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
	const record = value as Record<string, unknown>;
	const out: string[] = [];
	if (typeof record.text === 'string') out.push(record.text);
	if (record.localized !== null && typeof record.localized === 'object') {
		for (const entry of Object.values(record.localized as Record<string, unknown>)) {
			if (
				entry !== null &&
				typeof entry === 'object' &&
				typeof (entry as Record<string, unknown>).text === 'string'
			) {
				out.push((entry as Record<string, unknown>).text as string);
			}
		}
	}
	return out;
}

/** Check one assertion. Returns a list of human-readable failures (empty = pass). */
export function checkAssertion(assertion: EvalAssertion, context: AssertionContext): string[] {
	const { result } = context;
	const document = result.document as SceneDocument;
	const nodes = flattenNodes(document.nodes);
	switch (assertion.type) {
		case 'stopReason':
			return result.stopReason === assertion.value
				? []
				: [`expected stopReason ${assertion.value}, got ${result.stopReason}`];
		case 'noErrorIssues': {
			const errors = result.issues.filter((issue) => issue.severity === 'error');
			return errors.length === 0
				? []
				: [`expected no error issues, got ${errors.map((issue) => issue.code).join(', ')}`];
		}
		case 'nodeCount': {
			const actual = nodes.filter((node) => node.type === assertion.nodeType).length;
			const min = assertion.min ?? 1;
			if (actual < min) {
				return [`expected at least ${min} ${assertion.nodeType} node(s), got ${actual}`];
			}
			if (assertion.max !== undefined && actual > assertion.max) {
				return [`expected at most ${assertion.max} ${assertion.nodeType} node(s), got ${actual}`];
			}
			return [];
		}
		case 'animationForNodeType': {
			const ids = new Set(
				nodes.filter((node) => node.type === assertion.nodeType).map((node) => node.id)
			);
			const found = document.animations.some(
				(animation) =>
					ids.has(animation.target) &&
					(assertion.property === undefined || animation.property === assertion.property)
			);
			return found
				? []
				: [
						`expected an animation for node type ${assertion.nodeType}${
							assertion.property ? ` on ${assertion.property}` : ''
						}`
					];
		}
		case 'hasParameter': {
			const parameter = document.parameters.find((item) => item.id === assertion.id);
			if (!parameter) return [`expected parameter ${assertion.id}`];
			if (assertion.parameterType !== undefined && parameter.type !== assertion.parameterType) {
				return [
					`expected parameter ${assertion.id} type ${assertion.parameterType}, got ${parameter.type}`
				];
			}
			return [];
		}
		case 'hasInteraction': {
			const interaction = document.interactions.find((item) => item.id === assertion.id);
			if (!interaction) return [`expected interaction ${assertion.id}`];
			const mismatches: string[] = [];
			if (assertion.control !== undefined && interaction.control !== assertion.control) {
				mismatches.push(`control ${String(interaction.control)} != ${assertion.control}`);
			}
			if (assertion.target !== undefined && interaction.target !== assertion.target) {
				mismatches.push(`target ${String(interaction.target)} != ${assertion.target}`);
			}
			if (assertion.parameter !== undefined && interaction.parameter !== assertion.parameter) {
				mismatches.push(`parameter ${String(interaction.parameter)} != ${assertion.parameter}`);
			}
			return mismatches.length === 0
				? []
				: [`interaction ${assertion.id} mismatch: ${mismatches.join(', ')}`];
		}
		case 'hasSimulation': {
			const simulation = document.simulations.find((item) => item.id === assertion.id);
			if (!simulation) return [`expected simulation ${assertion.id}`];
			return simulation.type === assertion.simulationType
				? []
				: [
						`expected simulation ${assertion.id} type ${assertion.simulationType}, got ${simulation.type}`
					];
		}
		case 'textContains': {
			const texts = nodes.flatMap((node) =>
				localizedTexts((node.props as Record<string, unknown> | undefined)?.text)
			);
			return texts.some((text) => text.includes(assertion.value))
				? []
				: [`expected text to contain "${assertion.value}"`];
		}
		case 'toolUsed':
			return result.toolCalls.some((call) => call.name === assertion.name)
				? []
				: [`expected tool ${assertion.name} to be used`];
		case 'toolNotUsed':
			return result.toolCalls.some((call) => call.name === assertion.name)
				? [`expected tool ${assertion.name} not to be used`]
				: [];
		case 'maxToolCalls':
			return result.toolCalls.length <= assertion.value
				? []
				: [`expected at most ${assertion.value} tool calls, got ${result.toolCalls.length}`];
		case 'maxTurns':
			return result.turns <= assertion.value
				? []
				: [`expected at most ${assertion.value} turns, got ${result.turns}`];
		case 'issueCodeAbsent':
			return result.issues.some((issue) => String(issue.code) === assertion.value)
				? [`expected issue code ${assertion.value} to be absent`]
				: [];
		default:
			return [`unknown assertion type: ${(assertion as { type?: string }).type ?? '?'}`];
	}
}
