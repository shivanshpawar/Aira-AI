import { setTimeout as delay } from "node:timers/promises";
import { aiFactory } from "./ai.factory.js";
import { resolveConfig } from "./config/config.resolver.js";
import { normalizeAIError } from "./utils/ai-error.js";

const requestConfig = (options) => {
	const deadline = AbortSignal.timeout(120_000);
	const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
	return resolveConfig({ ...options, signal });
};

const generationError = (error, { signal, provider }) =>
	normalizeAIError(signal.aborted ? signal.reason : error, { provider });

const generateResponse = async (conversation, options = {}) => {
	const config = requestConfig(options);
	const provider = aiFactory.getProvider(config.provider);
	try {
		return await provider.generateResponse(conversation, config);
	} catch (error) {
		throw generationError(error, config);
	}
};

async function* generateStream(conversation, options = {}) {
	const config = requestConfig(options);
	const provider = aiFactory.getProvider(config.provider);
	let started = false;

	for (let attempt = 0; ; attempt++) {
		try {
			config.signal.throwIfAborted();
			const events = await provider.generateStream(conversation, config);
			for await (const event of events) {
				started = true;
				yield event;
			}
			return;
		} catch (cause) {
			const error = generationError(cause, config);
			// Once the caller has seen a chunk, replaying the prompt would duplicate output.
			if (started || attempt > 0 || error.code !== "AI_UNAVAILABLE") throw error;
			await delay(600, undefined, { signal: config.signal }).catch((reason) => {
				throw generationError(reason, config);
			});
		}
	}
}

export const aiService = { generateResponse, generateStream };
