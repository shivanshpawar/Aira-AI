import { DEFAULT_GEMINI_MODEL, AI_PROVIDERS } from "../ai.constants.js";

export const GEMINI_CONFIG = {
	provider: AI_PROVIDERS.GEMINI,

	model: DEFAULT_GEMINI_MODEL,

	temperature: 0.7,

	maxOutputTokens: 8192,

	topP: 0.95,

	topK: 40,
};
