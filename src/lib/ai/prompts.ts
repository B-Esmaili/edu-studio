// Versioned prompt files (AI-005, docs sections 16.2 and 16.7).
// Changing a prompt file means bumping its version header and running evals.

import persianGuide from './prompts/persianGuide.md?raw';
import sceneGuide from './prompts/sceneGuide.md?raw';
import system from './prompts/system.md?raw';

export const PROMPT_VERSION = 3;

export const SYSTEM_PROMPT = system;
export const SCENE_GUIDE = sceneGuide;
export const PERSIAN_GUIDE = persianGuide;
