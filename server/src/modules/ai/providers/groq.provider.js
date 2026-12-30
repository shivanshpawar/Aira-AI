import Groq from "groq-sdk";

import { env } from "../../../config/env.js";
import { buildGroqMessages } from "../adapters/groq.adapter.js";
import { createAIProviderContract } from "../contracts/ai-provider.contract.js";
import { createAIResponse } from "../utils/ai-response.js";
import { createDoneEvent, createTokenEvent } from "../contracts/ai-stream-event.js";
import { normalizeAIError } from "../utils/ai-error.js";

let client;
const getClient = () => (client ??= new Groq({ apiKey: env.GROQ_API_KEY, maxRetries: 0 }));

const listModels = async (signal) => {
	const { data } = await getClient().models.list({ signal });
	return data.filter((model) => model.active !== false).map(({ id }) => id);
};

const generateResponse = async (conversation, options = {}) => {
	try {
		// Groq expects a chat-completions payload, so adapt the neutral conversation first.
		const messages = buildGroqMessages(conversation, options.systemPrompt);

		const response = await getClient().chat.completions.create(
			{
				model: options.model,

				messages,

				temperature: options.temperature,

				max_completion_tokens: options.maxOutputTokens,

				top_p: options.topP,
			},
			{ signal: options.signal },
		);

		const content = response.choices[0]?.message?.content?.trim();

		if (!content) {
			throw new Error("Groq returned an empty response.");
		}

		// Convert Groq's response fields into the result shape used by the message service.
		return createAIResponse({
			content,

			provider: options.provider,

			model: options.model,

			finishReason: response.choices[0].finish_reason ?? null,

			usage: {
				prompt: response.usage?.prompt_tokens ?? 0,

				completion: response.usage?.completion_tokens ?? 0,

				total: response.usage?.total_tokens ?? 0,
			},
		});
	} catch (error) {
		throw normalizeAIError(error, { provider: options.provider });
	}
};

const generateStream = async (conversation, options = {}) => {
	try {
		const messages = buildGroqMessages(conversation, options.systemPrompt);

		const request = {
			model: options.model,
			messages,
			temperature: options.temperature,
			max_completion_tokens: options.maxOutputTokens,
			top_p: options.topP,
			stream: true,
		};

		const stream = await getClient().chat.completions.create(
			request,
			options.signal
				? {
						signal: options.signal,
					}
				: undefined,
		);

		// Expose a normalized event stream so callers are independent of Groq chunk details.
		return (async function* () {
			let finalUsage = null;
			let finalFinishReason = null;
			let receivedContent = false;

			try {
				for await (const chunk of stream) {
					const choice = chunk.choices?.[0];

					const content = choice?.delta?.content ?? "";

					if (content) {
						receivedContent ||= Boolean(content.trim());
						yield createTokenEvent(content);
					}

					if (choice?.finish_reason) {
						finalFinishReason = choice.finish_reason;
					}

					const usage = chunk.x_groq?.usage ?? chunk.usage;
					if (usage) {
						finalUsage = {
							prompt: usage.prompt_tokens ?? 0,
							completion: usage.completion_tokens ?? 0,
							total: usage.total_tokens ?? 0,
						};
					}
				}

				if (!receivedContent) {
					throw new Error("Groq returned an empty response.");
				}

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

export const groqProvider = createAIProviderContract({
	listModels,
	generateResponse,
	generateStream,
});
