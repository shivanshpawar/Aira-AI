import { GoogleGenAI, ThinkingLevel } from "@google/genai";

import { env } from "../../../config/env.js";
import { buildGeminiMessages } from "../adapters/gemini.adapter.js";
import { AI_MODELS, DEFAULT_GEMINI_MODEL } from "../ai.constants.js";
import { createAIProviderContract } from "../contracts/ai-provider.contract.js";
import { createAIResponse } from "../utils/ai-response.js";
import { createDoneEvent, createTokenEvent } from "../contracts/ai-stream-event.js";
import { normalizeAIError } from "../utils/ai-error.js";

let client;
const getClient = () => (client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }));

const listModels = async (signal) => {
	const page = await getClient().models.list({ config: { pageSize: 1000, abortSignal: signal } });
	const ids = [];
	for await (const model of page) {
		if (model.supportedActions?.includes("generateContent")) {
			ids.push(model.name.replace(/^models\//, ""));
		}
	}
	return ids;
};

const buildGenerationConfig = (options, model) => {
	const config = {
		temperature: options.temperature,
		maxOutputTokens: options.maxOutputTokens,
		topP: options.topP,
		topK: options.topK,
		abortSignal: options.signal,
		// The 2.5 API sets a token budget. Flash 3 models use a named level.
		thinkingConfig:
			model === AI_MODELS.GEMINI_2_5_FLASH
				? { thinkingBudget: 0 }
				: { thinkingLevel: ThinkingLevel.MINIMAL },
	};

	if (options.systemPrompt) {
		config.systemInstruction = options.systemPrompt;
	}

	return config;
};

const generateResponse = async (conversation, options = {}) => {
	const model = options.model || DEFAULT_GEMINI_MODEL;

	try {
		// Gemini needs its own role and attachment shape, so adapt the neutral conversation first.
		const contents = await buildGeminiMessages(conversation, options.signal);

		const response = await getClient().models.generateContent({
			model,
			contents,
			config: buildGenerationConfig(options, model),
		});

		// Normalize Gemini metadata so services do not depend on provider-specific field names.
		return createAIResponse({
			content: response.text,

			provider: options.provider,

			model,

			finishReason: response.candidates?.[0]?.finishReason ?? null,

			usage: {
				prompt: response.usageMetadata?.promptTokenCount ?? 0,

				completion: response.usageMetadata?.candidatesTokenCount ?? 0,

				total: response.usageMetadata?.totalTokenCount ?? 0,
			},
		});
	} catch (error) {
		throw normalizeAIError(error, { provider: options.provider });
	}
};

const generateStream = async (conversation, options = {}) => {
	const model = options.model || DEFAULT_GEMINI_MODEL;

	try {
		const contents = await buildGeminiMessages(conversation, options.signal);

		const stream = await getClient().models.generateContentStream({
			model,
			contents,
			config: buildGenerationConfig(options, model),
		});

		// Yield the application's normalized events, not Gemini chunks, to keep controllers vendor-agnostic.
		return (async function* () {
			let finalUsage = null;
			let finalFinishReason = null;

			try {
				for await (const chunk of stream) {
					const text = chunk.text ?? "";

					if (text) {
						yield createTokenEvent(text);
					}

					const candidate = chunk.candidates?.[0];

					if (candidate?.finishReason) {
						finalFinishReason = candidate.finishReason;
					}

					if (chunk.usageMetadata) {
						finalUsage = {
							prompt: chunk.usageMetadata.promptTokenCount ?? 0,

							completion: chunk.usageMetadata.candidatesTokenCount ?? 0,

							total: chunk.usageMetadata.totalTokenCount ?? 0,
						};
					}
				}

				// Usage and finish reason may arrive after the final text chunk.
				yield createDoneEvent({
					finishReason: finalFinishReason,
					usage: finalUsage,
				});
			} catch (error) {
				throw normalizeAIError(error, { provider: options.provider });
			}
		})();
	} catch (error) {
		throw normalizeAIError(error, { provider: options.provider });
	}
};

export const geminiProvider = createAIProviderContract({
	listModels,
	generateResponse,
	generateStream,
});
