// Simulation stepping (docs section 10.2/10.3, MATH-008). Fixed-step pure
// simulation types from the module registry, stepped from absolute time with
// checkpoints cached per simulation and parameter hash.

import type { CompiledScene } from './compile.ts';
import type { SimSnapshot } from './frame.ts';
import type { ModuleRegistry, SimValue, SimulationTypeDef } from '../module/sdk.ts';
import { compileExpression, evaluateExpression, type EvalEnv } from '../expr/index.ts';

// ---------------------------------------------------------------------------
// Parameter hashing and path lookup
// ---------------------------------------------------------------------------

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
}

function hashString(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Deterministic hash of one simulation's parameters and seed. */
export function hashSimParams(params: unknown, seed: number): string {
  return hashString(`${stableStringify(params)}|${seed}`);
}

function cloneSimValue(value: SimValue): SimValue {
  if (Array.isArray(value)) return value.length === 3 ? [value[0]!, value[1]!, value[2]!] : [...value];
  return value;
}

function tokenizePath(path: string): (string | number)[] | null {
  const tokens: (string | number)[] = [];
  const pattern = /([A-Za-z_][A-Za-z0-9_]*)|\[(\d+)\]/g;
  let index = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(path)) !== null) {
    const between = path.slice(index, match.index);
    if (between !== '' && between !== '.') return null;
    if (match[1] !== undefined) tokens.push(match[1]);
    else tokens.push(Number(match[2]));
    index = pattern.lastIndex;
  }
  if (index !== path.length || tokens.length === 0) return null;
  return tokens;
}

/** Read one output path, like `position` or `bodies[0].position.x`, from a flat output record. */
export function lookupOutputPath(
	outputs: Record<string, SimValue> | undefined,
	path: string
): SimValue | undefined {
	if (!outputs) return undefined;
	const record = outputs as Record<string, unknown>;
	if (Object.prototype.hasOwnProperty.call(record, path)) {
		const direct = record[path];
		return direct === undefined ? undefined : (direct as SimValue);
	}
	const tokens = tokenizePath(path);
	if (!tokens) return undefined;
	let current: unknown = outputs;
	for (const token of tokens) {
		if (current === null || typeof current !== 'object') return undefined;
		if (Array.isArray(current)) {
			if (typeof token !== 'number' || token < 0 || token >= current.length) return undefined;
			current = current[token];
		} else {
			if (typeof token !== 'string') return undefined;
			current = (current as Record<string, unknown>)[token];
		}
	}
	if (
		typeof current === 'number' ||
		typeof current === 'boolean' ||
		typeof current === 'string'
	) {
		return current;
	}
	if (Array.isArray(current) && current.every((part) => typeof part === 'number')) {
		return current as SimValue;
	}
	return undefined;
}

/** Read a simulation output path from a snapshot record. */
export function lookupSimOutput(
	snapshots: Record<string, SimSnapshot>,
	simId: string,
	path: string
): SimValue | undefined {
	return lookupOutputPath(snapshots[simId]?.outputs, path);
}

/** Map of sim id to flat outputs, for `sim["id"].<output>` expressions. */
export function simOutputsById(snapshots: Record<string, SimSnapshot>): Record<string, Record<string, SimValue>> {
  const out: Record<string, Record<string, SimValue>> = {};
  for (const [id, snapshot] of Object.entries(snapshots)) out[id] = snapshot.outputs;
  return out;
}

// ---------------------------------------------------------------------------
// Stepping
// ---------------------------------------------------------------------------

/**
 * Resolve `$expr` values inside simulation params with the current document
 * parameters, recursively. Used at compile time (defaults) and at runtime
 * (parameter overrides), so parameters can drive a simulation and invalidate
 * its checkpoints through the parameter hash.
 */
export function resolveSimulationParams(
	raw: Record<string, unknown> | undefined,
	params: Record<string, unknown>,
	duration: number,
	functionLookup?: EvalEnv['functionLookup']
): Record<string, unknown> {
	if (!raw) return {};
	const env: EvalEnv = {
		params,
		time: 0,
		duration,
		...(functionLookup ? { functionLookup } : {})
	};
	const resolveValue = (value: unknown): unknown => {
		if (Array.isArray(value)) return value.map(resolveValue);
		if (value !== null && typeof value === 'object') {
			const record = value as Record<string, unknown>;
			if (typeof record.$expr === 'string' && Object.keys(record).length === 1) {
				const compiled = compileExpression(record.$expr);
				if (!compiled.ast) return undefined;
				try {
					return evaluateExpression(compiled.ast, env);
				} catch {
					return undefined;
				}
			}
			const out: Record<string, unknown> = {};
			for (const [key, item] of Object.entries(record)) out[key] = resolveValue(item);
			return out;
		}
		return value;
	};
	return resolveValue(raw) as Record<string, unknown>;
}

interface ResolvedSimulation {
  id: string;
  type: SimulationTypeDef;
  params: Record<string, unknown>;
  seed: number;
  dt: number;
  checkpointEvery: number;
  maxSteps: number;
  paramsHash: string;
}

interface SimCacheEntry {
  paramsHash: string;
  /** Checkpoint states keyed by step; step 0 is always the initial state. */
  states: Map<number, unknown>;
}

function resolveSimulation(
  sim: CompiledScene['simulations'][number],
  registry: ModuleRegistry | undefined,
  paramValues: Record<string, unknown>,
  duration: number,
  functionLookup?: EvalEnv['functionLookup']
): ResolvedSimulation | null {
  const type = registry?.getSimulationType(sim.type);
  if (!type) return null;
  const resolvedParams = resolveSimulationParams(sim.params, paramValues, duration, functionLookup);
  const parsed = type.paramsSchema.safeParse(resolvedParams);
  if (!parsed.success) return null;
  const params = parsed.data as Record<string, unknown>;
  return {
    id: sim.id,
    type,
    params,
    seed: sim.seed,
    dt: sim.dt,
    checkpointEvery: Math.max(1, sim.checkpointEvery),
    maxSteps: sim.maxSteps,
    paramsHash: hashSimParams(params, sim.seed)
  };
}

function targetStep(time: number, dt: number, maxSteps: number): number {
  if (!(dt > 0)) return 0;
  const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
  const steps = Math.floor(safeTime / dt + 1e-9);
  return Math.max(0, Math.min(maxSteps, steps));
}

function stepSimulation(
  resolved: ResolvedSimulation,
  target: number,
  from: number,
  fromState: unknown,
  cache: SimCacheEntry | null
): unknown {
  let state = fromState;
  for (let step = from + 1; step <= target; step++) {
    try {
      state = resolved.type.step(state, resolved.params, resolved.dt);
    } catch {
      break;
    }
    if (cache && step % resolved.checkpointEvery === 0 && step !== target) {
      cache.states.set(step, state);
    }
  }
  return state;
}

function makeSnapshot(resolved: ResolvedSimulation, state: unknown, step: number): SimSnapshot {
  const outputs: Record<string, SimValue> = {};
  for (const output of resolved.type.outputs) {
    try {
      const value = resolved.type.read(state, output.path);
      if (value !== undefined) outputs[output.path] = cloneSimValue(value);
    } catch {
      // Missing outputs stay undefined.
    }
  }
  return {
    simId: resolved.id,
    step,
    time: step * resolved.dt,
    paramsHash: resolved.paramsHash,
    outputs
  };
}

/** Step every simulation of a compiled scene once, without checkpoint cache. */
export function evaluateSimulations(
  compiled: CompiledScene,
  time: number,
  params: Record<string, unknown>,
  registry: ModuleRegistry | undefined
): Record<string, SimSnapshot> {
  const snapshots: Record<string, SimSnapshot> = {};
  const functionLookup = registry
    ? (name: string) => registry.getExpressionFunction(name)
    : undefined;
  for (const sim of compiled.simulations) {
    const resolved = resolveSimulation(sim, registry, params, compiled.duration, functionLookup);
    if (!resolved) continue;
    const target = targetStep(time, resolved.dt, resolved.maxSteps);
    let state: unknown;
    try {
      state = resolved.type.create(resolved.params, resolved.seed);
    } catch {
      continue;
    }
    state = stepSimulation(resolved, target, 0, state, null);
    snapshots[resolved.id] = makeSnapshot(resolved, state, target);
  }
  return snapshots;
}

/**
 * Stateful runner owned by a runtime: checkpoints are cached per simulation
 * and parameter hash, and reused across evaluate calls and seeks.
 */
export class SimulationRunner {
  private readonly cache = new Map<string, SimCacheEntry>();

  constructor(
    private readonly compiled: CompiledScene,
    private readonly registry?: ModuleRegistry
  ) {}

  /** Drop cached checkpoints for one simulation, or all simulations (INTERACT-004). */
  reset(simId?: string): void {
    if (simId === undefined) this.cache.clear();
    else this.cache.delete(simId);
  }

  evaluate(time: number, params: Record<string, unknown> = {}): Record<string, SimSnapshot> {
    const snapshots: Record<string, SimSnapshot> = {};
    const functionLookup = this.registry
      ? (name: string) => this.registry!.getExpressionFunction(name)
      : undefined;
    for (const sim of this.compiled.simulations) {
      const resolved = resolveSimulation(sim, this.registry, params, this.compiled.duration, functionLookup);
      if (!resolved) continue;
      let entry = this.cache.get(resolved.id);
      if (!entry || entry.paramsHash !== resolved.paramsHash) {
        let initial: unknown;
        try {
          initial = resolved.type.create(resolved.params, resolved.seed);
        } catch {
          continue;
        }
        entry = { paramsHash: resolved.paramsHash, states: new Map([[0, initial]]) };
        this.cache.set(resolved.id, entry);
      }
      const target = targetStep(time, resolved.dt, resolved.maxSteps);
      let best = 0;
      let bestState = entry.states.get(0);
      for (const [step, state] of entry.states) {
        if (step <= target && step >= best) {
          best = step;
          bestState = state;
        }
      }
      const state = stepSimulation(resolved, target, best, bestState, entry);
      snapshots[resolved.id] = makeSnapshot(resolved, state, target);
    }
    return snapshots;
  }
}
