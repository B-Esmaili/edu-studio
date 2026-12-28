// Mathematics module v0 (Phase 7, MATH-003..008): coordinate systems, vectors,
// functions, parametric and polar curves, calculus, linear algebra,
// trigonometry, vector fields, slope fields and the ODE simulation. Depends on
// core only. Every node type is either a declarative expansion or a pure
// evaluator; there is no module-specific renderer path.

import { defineModule } from '../../core/module/sdk.ts';
import { mathEvaluatorNodes } from './evaluators.ts';
import { mathExpansionNodes } from './expansion.ts';
import { mathFunctions } from './expressions.ts';
import { mathExamples } from './example.ts';
import { mathOdeSimulation } from './ode.ts';

export const mathNodes = [...mathExpansionNodes, ...mathEvaluatorNodes];
export const mathSimulations = [mathOdeSimulation];

export const mathDocs: Record<string, string> = {
	'math.axes':
		'# math.axes\nProps: span [xMin, xMax, yMin, yMax] (default [-5, 5, -4, 4]), step (positive, default 1), labels (default true), grid (default false), origin [x, y] (default [0, 0]), labelSize, tickSize. Expands to axis lines, tick marks, localized numeric labels and optional grid lines in the XY plane. Labels follow the document digits. Animations: create/destroy on the node, draw on the axis lines.',
	'math.numberLine':
		'# math.numberLine\nProps: span [min, max] (default [-5, 5]), step (default 1), labels (default true), labelSize, tickSize. Single horizontal number line with ticks and localized labels.',
	'math.vector':
		'# math.vector\nProps: start (vec3, default [0, 0, 0]), end (vec3, required), label (localized text), labelOffset (vec3, default [0, 0.35, 0]), labelSize, shaftRadius, headRadius, headLength, flat. Expands to an arrow plus optional label at the midpoint. Animatable: props.start, props.end (keys follow the derived arrow).',
	'math.vectorSum':
		'# math.vectorSum\nProps: a (vec3), b (vec3), start (vec3, default [0, 0, 0]), labelA, labelB, labelSum, labelOffset, labelSize, bColor, sumColor (default #34d399). Expands to vector a from start, vector b from the tip of a, and the resultant arrow from start to start + a + b.',
	'math.projection':
		'# math.projection\nProps: vector (vec3, bindable), onto (vec3, bindable), color (projected arrow color), showDrop (default true), markSize (default 0.22). Expands to the projected arrow project(vector, onto), a dashed drop line from the vector tip to the projection foot, and a right-angle mark at the foot. Follows changes to vector and onto.',
	'math.rightAngle':
		'# math.rightAngle\nProps: at (vec3, default [0, 0, 0]), dirA (vec3, default [1, 0, 0]), dirB (vec3, default [0, 1, 0]), size (default 0.3). Expands to two line segments that form a square corner mark.',
	'math.matrix':
		'# math.matrix\nProps: values (rows of numbers, 1 to 8 rows), decimals, cellWidth (default 1), cellHeight (default 0.7), fontSize (default 0.45), bracketWidth. Expands to centered world text cells with square brackets. Numbers are formatted with the document digits and locale. Cell values are static numbers in v0.',
	'math.functionGraph':
		'# math.functionGraph\nProps: of (expression in x, may use built-in and math functions), domain [x0, x1] (default [-4, 4]), samples (2..2048, default 128), color, lineWidth, jumpThreshold (default 2). Samples the function and returns one or more polyline items. Large jumps near asymptotes split the curve. Animation: draw reveals by increasing x (samples are uniform), keys on props.domain and props.of.',
	'math.tangent':
		'# math.tangent\nProps: of (expression in x), at (bindable x, default 0), derivative (optional expression in x), length (default 1.5), h (central difference step, default 1e-4), pointRadius, lineColor, pointColor. Returns the tangent line item and the point item. Without derivative the slope uses a central difference; follows props.at.',
	'math.integralRegion':
		'# math.integralRegion\nProps: of (expression in x), a (default 0), b (default 1), samples (default 64), baseline (default 0), color. Returns one filled polygon between the curve and the baseline from a to b.',
	'math.riemannSum':
		'# math.riemannSum\nProps: of (expression in x), a (default 0), b (default 1), count (default 8, clamped 1..256), mode (left | right | midpoint, default left), depth (default 0.06), color. Returns one box item per rectangle. Animatable: props.a, props.b, props.count, props.mode, props.of.',
	'math.linearTransform':
		'# math.linearTransform\nProps: matrix (row-major [m00, m01, m10, m11], default identity), range (default 2), step (default 1), showGrid (default true), showBasis (default true), points ([[x, y], ...]), gridColor, xColor, yColor, pointRadius, pointColor. Returns transformed grid lines, basis arrows (images of (1, 0) and (0, 1)) and transformed tracked points for a 2x2 matrix.',
	'math.parametricCurve':
		'# math.parametricCurve\nProps: x and y (expressions in t; may use built-in and math functions), range [t0, t1] (default [0, 2*pi]), samples (2..2048, default 128), closed (default false), jumpThreshold (default 2), color, lineWidth. Samples x(t), y(t) into polylines in the XY plane. Non-finite samples and large jumps split the curve. Animation: draw.',
	'math.polarCurve':
		'# math.polarCurve\nProps: r (expression in theta), range [t0, t1] (default [0, 2*pi]), samples (2..2048, default 256), closed (default false), jumpThreshold (default 2), color, lineWidth. Samples r(theta) as points (r*cos(theta), r*sin(theta)) in the XY plane. Non-finite samples and large jumps split the curve.',
	'math.unitCircle':
		'# math.unitCircle\nProps: radius (bindable, default 1), angle (bindable radians, default 0), showRadius (default true), showProjections (default true), showPoint (default true), samples (8..512, default 64), color, pointColor (default #fbbf24). Returns the circle, a radius line from the origin to the angle point, dashed sine and cosine projection lines and the point item. Follows props.angle and props.radius.',
	'math.angleArc':
		'# math.angleArc\nProps: at (vec3, default [0, 0, 0]), radius (bindable, default 0.8), from (bindable radians, default 0), to (bindable radians, default pi/2), samples (default 32), showRays (default false), color, lineWidth. Returns one arc polyline in the XY plane and optional ray lines from the vertex to each arc end. The arc runs from `from` to `to` in that order.',
	'math.vectorField':
		'# math.vectorField\nProps: fx and fy (expressions in x and y), domain [x0, x1, y0, y1] (default [-3, 3, -3, 3]), nx (1..24, default 9), ny (1..24, default 9), scale (bindable, default 0.35), normalize (default false), color, shaftRadius, headRadius, headLength. Returns one arrow item per grid cell at cell centers; zero and invalid vectors are skipped.',
	'math.slopeField':
		'# math.slopeField\nProps: fx and fy (expressions in x and y), domain [x0, x1, y0, y1] (default [-3, 3, -3, 3]), nx (1..24, default 11), ny (1..24, default 11), scale (bindable, default 0.35), normalize (default true: unit direction arrows), point (vec3, bound to a simulation with { "$sim": { "sim": "ode", "path": "position" } }), pointRadius (default 0.08), color, pointColor (default #fbbf24), shaftRadius, headRadius, headLength. Returns one arrow item per grid cell at cell centers plus an optional point item for the bound state; zero and invalid vectors are skipped.',
	'math.ode':
		'# math.ode\nSimulation type. Params: fx and fy (expressions in x, y and t for dx/dt and dy/dt), x0 (default 0), y0 (default 0), method (euler | rk4, default rk4). Default dt 1/60. Outputs: x, y, t, position ([x, y, 0]). Step count comes from absolute time floor(t / dt), capped at maxSteps; checkpoints every checkpointEvery steps.',
	'math.deg': '# math.deg\nConvert radians to degrees.',
	'math.rad': '# math.rad\nConvert degrees to radians.',
	'math.reject': '# math.reject\nreject(a, b): component of vector a perpendicular to b (a - project(a, b)). Works on vec2 and vec3.',
	'math.angleBetween': '# math.angleBetween\nangleBetween(a, b): angle between two vectors in radians, in [0, pi].',
	'math.midpoint': '# math.midpoint\nmidpoint(a, b): point halfway between two vectors or points.',
	'math.rotate': '# math.rotate\nrotate(v, angle): rotate a vec2 or vec3 around the z axis by angle radians.',
	'math.det2': '# math.det2\ndet2(rows or numbers): determinant of a 2x2 matrix. Pass two vec2 rows or four numbers [a, b, c, d].',
	'math.det3': '# math.det3\ndet3(rows or numbers): determinant of a 3x3 matrix. Pass three vec3 rows or nine numbers in row order.',
	'math.matVec':
		'# math.matVec\nmatVec(rows..., vector): multiply a matrix by a vector. Pass two vec2 rows then a vec2, or three vec3 rows then a vec3.',
	'math.matMul':
		'# math.matMul\nmatMul(rows of A, rows of B): multiply two square matrices. Pass two vec2 rows of A then two vec2 rows of B (2x2), or three vec3 rows of A then three vec3 rows of B (3x3). Returns the product as rows; index it in expressions, e.g. matMul(...)[0].',
	'math.transpose':
		'# math.transpose\ntranspose(matrix): transpose a square matrix given as two vec2 rows, three vec3 rows, or 4 / 9 numbers in row order. Returns the transpose as rows; index it in expressions, e.g. transpose(...)[0][1].',
	'math.identity':
		'# math.identity\nidentity(n): identity matrix of size 2 or 3, returned as rows. Other sizes return NaN.',
	'math.eigen2':
		'# math.eigen2\neigen2(matrix): eigenvalues and unit eigenvectors of a 2x2 matrix (two vec2 rows or four numbers). Returns [[lambda1, lambda2], vector1, vector2] with lambda1 >= lambda2. Complex eigenvalues return NaN.'
};

export function mathModule() {
	return defineModule({
		manifest: {
			id: 'math',
			version: '0.1.0',
			title: 'Mathematics',
			titleFa: 'ریاضی',
			summary: 'Math vocabulary: axes, number line, vectors, projections, function graphs, parametric and polar curves, calculus regions, matrices, linear transforms, unit circle, angle arcs, vector fields, slope fields and the ODE simulation.',
			dependencies: { core: '^1.0.0' },
			namespace: 'math'
		},
		nodes: mathNodes,
		simulations: mathSimulations,
		expressions: mathFunctions,
		examples: mathExamples,
		docs: mathDocs
	});
}

export { mathFunctions, mathExamples };
