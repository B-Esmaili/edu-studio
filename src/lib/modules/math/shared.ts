// Shared helpers for the math module (Phase 7, MATH-003..005): prop readers,
// derived-node builders and expression evaluation with the math functions.

import {
	compileExpression,
	evaluateExpression,
	type AstNode,
	type ExprFunction
} from '../../core/expr/index.ts';
import type { MaterialSpec, SceneNode, Vec3 } from '../../core/ir/types.ts';
import type { ExpansionContext, ExpressionFunctionDef } from '../../core/module/sdk.ts';

export type PropRecord = Record<string, unknown>;

export function record(value: unknown): PropRecord {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as PropRecord)
		: {};
}

export function num(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function vec2(value: unknown, fallback: [number, number]): [number, number] {
	if (
		Array.isArray(value) &&
		value.length === 2 &&
		typeof value[0] === 'number' &&
		typeof value[1] === 'number' &&
		Number.isFinite(value[0]) &&
		Number.isFinite(value[1])
	) {
		return [value[0], value[1]];
	}
	return fallback;
}

export function vec3(value: unknown, fallback: Vec3): Vec3 {
	if (
		Array.isArray(value) &&
		value.length === 3 &&
		typeof value[0] === 'number' &&
		typeof value[1] === 'number' &&
		typeof value[2] === 'number' &&
		Number.isFinite(value[0]) &&
		Number.isFinite(value[1]) &&
		Number.isFinite(value[2])
	) {
		return [value[0], value[1], value[2]];
	}
	return fallback;
}

export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

/** Copy node presentation fields and merge material overrides. */
export function copyMaterial(
	node: SceneNode,
	extra?: Record<string, unknown>
): MaterialSpec | undefined {
	const base: Record<string, unknown> = node.material
		? { ...(node.material as Record<string, unknown>) }
		: {};
	if (extra) {
		for (const [key, value] of Object.entries(extra)) {
			if (key === 'line' && record(value) && record(base.line)) {
				base.line = { ...record(base.line), ...record(value) };
			} else {
				base[key] = value;
			}
		}
	}
	return Object.keys(base).length > 0 ? (base as MaterialSpec) : undefined;
}

/** Derived node that inherits material, opacity and visibility from its owner. */
export function inherit(node: SceneNode, extra: Record<string, unknown>): SceneNode {
	const out: Record<string, unknown> = { ...extra };
	if (out.material === undefined && node.material !== undefined) out.material = node.material;
	if (out.opacity === undefined && node.opacity !== undefined) out.opacity = node.opacity;
	if (out.visible === undefined && node.visible !== undefined) out.visible = node.visible;
	return out as unknown as SceneNode;
}

/** Expression source for a node prop: the live authored prop when present, else a literal default. */
export function propSource(node: SceneNode, key: string, fallback: unknown): string {
	const props = record(node.props);
	if (props[key] !== undefined) return `node[${JSON.stringify(node.id)}].props.${key}`;
	return JSON.stringify(fallback);
}

export function expr(source: string): { $expr: string } {
	return { $expr: source };
}

/** One derived primitive line from two points or point expressions. */
export function lineNode(
	node: SceneNode,
	ctx: ExpansionContext,
	slot: string,
	from: unknown,
	to: unknown,
	material?: MaterialSpec
): SceneNode {
	const extra: Record<string, unknown> = {
		id: ctx.derivedId(slot),
		type: 'primitive.line',
		props: { from, to }
	};
	if (material !== undefined) extra.material = material;
	return inherit(node, extra);
}

/** One derived world text label. */
export function textNode(
	node: SceneNode,
	ctx: ExpansionContext,
	slot: string,
	text: unknown,
	position: unknown,
	size: number,
	material?: MaterialSpec
): SceneNode {
	const extra: Record<string, unknown> = {
		id: ctx.derivedId(slot),
		type: 'core.text',
		props: {
			text,
			typography: { size, weight: 400, align: 'center' },
			box: { anchorX: 'center', anchorY: 'middle', billboard: true }
		},
		transform: { position }
	};
	if (material !== undefined) extra.material = material;
	return inherit(node, extra);
}

/** Tick values from min to max (inclusive, bounded to 200 values). */
export function tickValues(min: number, max: number, step: number): number[] {
	const out: number[] = [];
	if (!(step > 0) || !Number.isFinite(min) || !Number.isFinite(max) || max < min) return out;
	const first = Math.ceil((min - 1e-9) / step) * step;
	for (let value = first; value <= max + 1e-9 && out.length < 200; value += step) {
		out.push(Math.abs(value) < step * 1e-9 ? 0 : Number(value.toFixed(10)));
	}
	return out;
}

/** Function table for evaluator expressions (`of` strings, derivatives). */
export function functionTable(functions: readonly ExpressionFunctionDef[]): Record<string, ExprFunction> {
	const table: Record<string, ExprFunction> = {};
	for (const def of functions) {
		const fn: ExprFunction = {
			name: def.name,
			args: def.args,
			returns: def.returns,
			evaluate: def.evaluate
		};
		table[def.name] = fn;
		if (!def.name.includes('.')) table[`math.${def.name}`] = fn;
	}
	return table;
}

export interface XEvaluator {
	ast: AstNode | null;
	at(x: number): number;
}

export interface VarsEvaluator {
	ast: AstNode | null;
	at(vars: Record<string, number>): number;
}

/** Compile an expression in the given number variables. Invalid sources give NaN. */
export function compileVars(
	source: string,
	variables: string[],
	functions: Record<string, ExprFunction>
): VarsEvaluator {
	let ast: AstNode | null = null;
	if (source.trim().length > 0) {
		const types: Record<string, 'number'> = {};
		for (const name of variables) types[name] = 'number';
		try {
			ast = compileExpression(source, { variables: types, functions }).ast;
		} catch {
			ast = null;
		}
	}
	const compiled = ast;
	return {
		ast: compiled,
		at(vars: Record<string, number>): number {
			if (compiled === null) return Number.NaN;
			try {
				const value = evaluateExpression(compiled, { vars, functions });
				return typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
			} catch {
				return Number.NaN;
			}
		}
	};
}

/** Compile an expression in `x` and evaluate it at points. Invalid sources give NaN. */
export function compileX(
	source: string,
	functions: Record<string, ExprFunction>
): XEvaluator {
	const evaluator = compileVars(source, ['x'], functions);
	return {
		ast: evaluator.ast,
		at(x: number): number {
			return evaluator.at({ x });
		}
	};
}
