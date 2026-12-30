import { AI_PROVIDERS, DEFAULT_PROVIDER } from "../ai.constants.js";
import { GEMINI_CONFIG } from "./gemini.config.js";
import { GROQ_CONFIG } from "./groq.config.js";
import { resolveSystemPrompt } from "./prompt.resolver.js";

export const resolveConfig = (options = {}) => {
	const provider = options.provider ?? DEFAULT_PROVIDER;
	const defaults = provider === AI_PROVIDERS.GEMINI ? GEMINI_CONFIG : GROQ_CONFIG;
	return {
		...defaults,
		...options,
		provider,
		systemPrompt: resolveSystemPrompt(options.systemPrompt),
	};
};
