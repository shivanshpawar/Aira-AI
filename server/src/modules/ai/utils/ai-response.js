import { normalizeTokenUsage } from "./token-usage.js";
import { AIProviderError } from "../errors/ai-error.js";

const createAIResponse = ({
	content = "",
	provider,
	model,
	finishReason = null,
	usage = {},
}) => {
	if (!content?.trim()) {
		throw new AIProviderError({ message: "The model returned an empty reply.", retryable: true });
	}

	return {
		content,

		provider,

		model,

		finishReason,

		usage: normalizeTokenUsage(usage),
	};
};

export { createAIResponse };
