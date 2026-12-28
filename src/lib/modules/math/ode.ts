// Ordinary differential equation simulation (Phase 7, MATH-008). Fixed-step
// Euler or RK4 integration of dx/dt = fx(x, y, t), dy/dt = fy(x, y, t).

import { z } from '../../core/ir/z.ts';
import type { SimulationTypeDef } from '../../core/module/sdk.ts';
import { mathFunctions } from './expressions.ts';
import { compileVars, functionTable, type VarsEvaluator } from './shared.ts';

export interface MathOdeParams extends Record<string, unknown> {
  fx: string;
  fy: string;
  x0?: number;
  y0?: number;
  method?: 'euler' | 'rk4';
}

export interface MathOdeState {
  x: number;
  y: number;
  t: number;
  /** Recent trajectory as flat [x0, y0, x1, y1, ...], bounded to 512 points. */
  path: number[];
}

const FUNCTIONS = functionTable(mathFunctions);
const MAX_PATH_POINTS = 512;

// Compiled expression cache keyed by source; pure memoization, no state.
const expressionCache = new Map<string, VarsEvaluator>();

function evaluator(source: string): VarsEvaluator {
  let compiled = expressionCache.get(source);
  if (!compiled) {
    if (expressionCache.size >= 64) expressionCache.clear();
    compiled = compileVars(source, ['x', 'y', 't'], FUNCTIONS);
    expressionCache.set(source, compiled);
  }
  return compiled;
}

function evaluateDerivative(
  fx: VarsEvaluator,
  fy: VarsEvaluator,
  x: number,
  y: number,
  t: number
): [number, number] {
  return [fx.at({ x, y, t }), fy.at({ x, y, t })];
}

export const mathOdeParamsSchema = z.strictObject({
  /** dx/dt as an expression in x, y and t. */
  fx: z.string().min(1),
  /** dy/dt as an expression in x, y and t. */
  fy: z.string().min(1),
  x0: z.number().optional(),
  y0: z.number().optional(),
  method: z.enum(['euler', 'rk4']).optional()
});

export const mathOdeSimulation: SimulationTypeDef<MathOdeState, MathOdeParams> = {
  id: 'math.ode',
  title: 'Ordinary differential equation',
  titleFa: 'معادله دیفرانسیل',
  summary:
    'Fixed-step Euler or RK4 integration of dx/dt = fx(x, y, t) and dy/dt = fy(x, y, t). Outputs x, y, t and position.',
  tags: ['math', 'ode', 'simulation', 'calculus'],
  paramsSchema: mathOdeParamsSchema as unknown as SimulationTypeDef<MathOdeState, MathOdeParams>['paramsSchema'],
  defaultDt: 1 / 60,
  create: (params) => {
    const x = params.x0 ?? 0;
    const y = params.y0 ?? 0;
    return { x, y, t: 0, path: [x, y] };
  },
  step: (state, params, dt) => {
    const fx = evaluator(params.fx);
    const fy = evaluator(params.fy);
    const { x, y, t } = state;
    let nextX: number;
    let nextY: number;
    if ((params.method ?? 'rk4') === 'euler') {
      const [k1x, k1y] = evaluateDerivative(fx, fy, x, y, t);
      nextX = x + dt * k1x;
      nextY = y + dt * k1y;
    } else {
      const [k1x, k1y] = evaluateDerivative(fx, fy, x, y, t);
      const [k2x, k2y] = evaluateDerivative(fx, fy, x + (dt / 2) * k1x, y + (dt / 2) * k1y, t + dt / 2);
      const [k3x, k3y] = evaluateDerivative(fx, fy, x + (dt / 2) * k2x, y + (dt / 2) * k2y, t + dt / 2);
      const [k4x, k4y] = evaluateDerivative(fx, fy, x + dt * k3x, y + dt * k3y, t + dt);
      nextX = x + (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
      nextY = y + (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
    }
    if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return state;
    const maxValues = MAX_PATH_POINTS * 2;
    const path =
      state.path.length >= maxValues
        ? [...state.path.slice(state.path.length - maxValues + 2), nextX, nextY]
        : [...state.path, nextX, nextY];
    return { x: nextX, y: nextY, t: t + dt, path };
  },
  outputs: [
    { path: 'x', type: 'number', summary: 'Current x value.' },
    { path: 'y', type: 'number', summary: 'Current y value.' },
    { path: 't', type: 'number', summary: 'Simulation time in seconds.' },
    { path: 'position', type: 'vec3', summary: 'Current point [x, y, 0].' }
  ],
  read: (state, path) => {
    if (path === 'x') return state.x;
    if (path === 'y') return state.y;
    if (path === 't') return state.t;
    if (path === 'position') return [state.x, state.y, 0];
    return Number.NaN;
  }
};
