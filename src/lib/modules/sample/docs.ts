// Long-form markdown docs for the sample module capabilities (SDK-002, SDK-005).
// The docs completeness test requires one entry per capability id.

export const SAMPLE_DOCS: Record<string, string> = {
	'sample.marker': `# Marker

Draws one sphere marker with a radius and color from node props.

## Props

- \`radius\` (number, required): sphere radius in world units.
- \`color\` (color, optional): hex color; defaults to \`#60a5fa\`.

## How it works

\`sample.marker\` expands to one derived \`core.mesh\` node with a sphere geometry.
The radius and color are bound with \`self.props.*\` expressions, so the marker
follows prop values and keyframe animations on \`props.*\`.
`,
	'sample.dots': `# Dots

Draws a horizontal row of evenly spaced spheres centered on the node origin.

## Props

- \`count\` (integer, 1 to 12): number of spheres.
- \`spacing\` (number, positive): distance between sphere centers.
- \`radius\` (number, positive): radius of each sphere.
- \`color\` (color, optional): hex color; defaults to \`#f472b6\`.

## How it works

\`sample.dots\` uses the pure evaluator path: \`evaluate(node, input)\` returns
one \`DerivedItem\` per dot with slot \`dot-<index>\`. The runtime adds the
node transform, opacity and visibility on top.
`,
	'sample.distance': `# sample.distance

Expression function: Euclidean distance between two 3D points.

## Signature

\`sample.distance(a, b) -> number\`

- \`a\`, \`b\`: \`vec3\` values.
- Returns \`NaN\` when an argument is not a 3-element numeric vector.

## Alias

The short alias \`distance(a, b)\` resolves to the same function.

## Example

\`\`\`
sample.distance(vec(0, 0, 0), vec(3, 4, 0))
\`\`\`

Returns \`5\`.
`
};
