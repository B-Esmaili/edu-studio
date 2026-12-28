// Long-form markdown docs for core module capabilities (SDK-002). The docs
// completeness test requires one entry per core capability id.

export const CORE_DOCS: Record<string, string> = {
	'core.group': `# Group

Container node. Children inherit its transform, opacity and visibility.

## Props

None. Put children in \`children\` and animation targets on the group id.
`,
	'core.text': `# Text

Shaped text in world or screen space. Uses the shared text pipeline
(normalize, bidi, HarfBuzz shaping, layout).

## Props

- \`text\`: localized text value (plain string, \`{ text, lang, dir }\` or \`{ localized }\`).
- \`typography\`: font size, weight, alignment, optional wrap width and language.
- \`box\`: optional screen anchor or billboard flag.
- \`strictGlyphs\`: set false to downgrade missing glyphs to warnings.
`,
	'core.mesh': `# Mesh

Renderable node with an inline \`GeometrySpec\` in \`props.geometry\`.

## Props

- \`geometry\` (required): primitive, composed or referenced geometry spec.
`,
	'core.camera': `# Camera

Scene camera. Only one camera node is active per scene; a default camera is
used when no camera node is present.

## Props

- \`projection\`: \`perspective\` (default) or \`orthographic\`.
- \`position\`, \`target\`, \`up\`: camera placement.
- \`fov\`, \`near\`, \`far\`, \`zoom\`: projection settings.
`,
	'core.light': `# Light

Adds a light to the frame state. Without light nodes, a default ambient and
directional rig is used.

## Props

- \`lightType\` (required): \`ambient\`, \`directional\`, \`hemisphere\` or \`point\`.
- \`color\`, \`intensity\`: light color and strength.
- \`position\`, \`target\`: placement for non-ambient lights.
`,
	'core.empty': `# Empty

Marker node with a transform. Use it as an anchor, target or grouping helper.

## Props

None.
`,
	'primitive.sphere': `# Sphere (primitive.sphere)

Wraps a sphere geometry. Expands to one \`core.mesh\`.

## Props

- \`radius\`: sphere radius (default 1).
- \`widthSegments\`, \`heightSegments\`: mesh resolution.
`,
	'primitive.box': `# Box (primitive.box)

Wraps a box geometry. Expands to one \`core.mesh\`.

## Props

- \`size\`: \`[width, height, depth]\` (default \`[1, 1, 1]\`).
`,
	'primitive.plane': `# Plane (primitive.plane)

Wraps a rectangular plane. Expands to one \`core.mesh\`.

## Props

- \`width\`, \`height\`: plane size in world units.
- \`segments\`: \`[columns, rows]\` mesh resolution.
`,
	'primitive.cylinder': `# Cylinder (primitive.cylinder)

Wraps a cylinder or cone (\`radiusTop: 0\`). Expands to one \`core.mesh\`.

## Props

- \`radiusTop\`, \`radiusBottom\`, \`height\`: dimensions.
- \`radialSegments\`, \`openEnded\`: tessellation and cap options.
`,
	'primitive.torus': `# Torus (primitive.torus)

Wraps a torus geometry. Expands to one \`core.mesh\`.

## Props

- \`radius\`, \`tube\`: ring and tube radii.
- \`radialSegments\`, \`tubularSegments\`: mesh resolution.
`,
	'primitive.circle': `# Circle (primitive.circle)

Wraps a circle, sector or arc in the XY plane. Expands to one \`core.mesh\`.

## Props

- \`radius\`: circle radius.
- \`startAngle\`, \`endAngle\`: angle range in radians.
- \`segments\`: tessellation; \`filled\`: fill or line loop.
`,
	'primitive.ring': `# Ring (primitive.ring)

Wraps an annulus or ring arc. Expands to one \`core.mesh\`.

## Props

- \`innerRadius\`, \`outerRadius\`: ring bounds.
- \`segments\`: tessellation.
`,
	'primitive.polygon': `# Polygon (primitive.polygon)

Wraps a filled or outlined 2D polygon triangulated with earcut.

## Props

- \`points\` (required): at least three \`[x, y]\` points.
- \`filled\`: fill (default) or outline.
- \`triangulate\`: must be \`earcut\` when present.
`,
	'primitive.polyline': `# Polyline (primitive.polyline)

Wraps an open or closed polyline. Expands to one \`core.mesh\`.

## Props

- \`points\` (required): at least two \`[x, y, z]\` points.
- \`closed\`: close the loop.
`,
	'primitive.line': `# Line (primitive.line)

Wraps a straight segment from \`from\` to \`to\`. Expands to one \`core.mesh\`.

## Props

- \`from\`, \`to\`: endpoint positions (default \`[0, 0, 0]\` to \`[1, 0, 0]\`).
- Use \`material.line\` for pixel width and dash pattern.
`,
	'primitive.arrow': `# Arrow (primitive.arrow)

Wraps an arrow from \`from\` to \`to\`. Expands to one \`core.mesh\`.

## Props

- \`from\`, \`to\`: endpoints.
- \`shaftRadius\`, \`headRadius\`, \`headLength\`: arrow dimensions.
- \`flat\`: draw as a flat 2D arrow in the XY plane.
`
};
