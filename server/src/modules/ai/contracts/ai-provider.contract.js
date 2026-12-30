/**
 * AI Provider Contract
 *
 * Every AI provider must implement:
 *
 * - listModels()
 * - generateResponse()
 * - generateStream()
 */

export const createAIProviderContract = ({ listModels, generateResponse, generateStream }) => {
	if (typeof listModels !== "function") {
		throw new TypeError("AI provider must implement listModels()");
	}

	if (typeof generateResponse !== "function") {
		throw new TypeError("AI provider must implement generateResponse()");
	}

	if (typeof generateStream !== "function") {
		throw new TypeError("AI provider must implement generateStream()");
	}

	return {
		listModels,
		generateResponse,
		generateStream,
	};
};
