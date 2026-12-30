import { env } from "../../config/env.js";
import { uploadsEnabled } from "../../config/imagekit.js";
import { ApiError } from "../../shared/errors/ApiError.js";
import { HTTP_STATUS } from "../../shared/constants/httpStatus.js";
import {
	AI_MODELS,
	AI_PROVIDERS,
	AI_PROVIDER_MODELS,
	DEFAULT_GEMINI_MODEL,
	DEFAULT_MODEL,
	isSupportedModel,
} from "./ai.constants.js";
import { aiFactory } from "./ai.factory.js";
import { isProviderAuthError } from "./utils/ai-error.js";

const labels = {
	[AI_MODELS.OPENAI_20B]: "GPT-OSS 20B",
	[AI_MODELS.OPENAI_120B]: "GPT-OSS 120B",
	[AI_MODELS.GEMINI_3_5_FLASH_LITE]: "Gemini 3.5 Lite",
	[AI_MODELS.GEMINI_3_1_FLASH_LITE]: "Gemini 3.1 Lite",
	[AI_MODELS.GEMINI_3_FLASH_PREVIEW]: "Gemini 3 Flash",
	[AI_MODELS.GEMINI_2_5_FLASH]: "Gemini 2.5 Flash",
};

export const getDefaultModel = (provider) =>
	provider === AI_PROVIDERS.GEMINI ? DEFAULT_GEMINI_MODEL : DEFAULT_MODEL;

const getConfiguredProviders = () => [
	...(env.GROQ_API_KEY ? [AI_PROVIDERS.GROQ] : []),
	...(env.GEMINI_API_KEY ? [AI_PROVIDERS.GEMINI] : []),
];

// Share discovery across concurrent requests. A temporary listing failure shouldn't
// disable a working chat, but an explicit credential rejection must not be ignored.
const cache = new Map();
const discover = async (id, previous) => {
	const supported = AI_PROVIDER_MODELS[id];
	try {
		const available = await aiFactory.getProvider(id).listModels(AbortSignal.timeout(5000));
		return supported.filter((model) => available.includes(model));
	} catch (error) {
		if (isProviderAuthError(error)) {
			console.warn(`${id} rejected its API key or denied model access.`);
			return [];
		}
		return previous ?? supported;
	}
};

const availableModels = (id) => {
	const now = Date.now();
	const current = cache.get(id);
	if (current && now < current.expires) return current.request;
	const request = discover(id, current?.request);
	cache.set(id, { request, expires: now + 60_000 });
	return request;
};

const describeProvider = async (id) => {
	const ids = await availableModels(id);
	if (!ids.length) return null;
	const preferred = getDefaultModel(id);
	return {
		id,
		label: id === AI_PROVIDERS.GEMINI ? "Gemini" : "Groq",
		defaultModel: ids.includes(preferred) ? preferred : ids[0],
		attachments: uploadsEnabled && id === AI_PROVIDERS.GEMINI,
		models: ids.map((id) => ({ id, label: labels[id] })),
	};
};

export const getModelCatalog = async () => {
	const providers = await Promise.all(getConfiguredProviders().map(describeProvider));
	return { uploadsEnabled, providers: providers.filter(Boolean) };
};

export const findAvailableProvider = async (id) => {
	if (!id) return (await getModelCatalog()).providers[0];
	return getConfiguredProviders().includes(id) ? describeProvider(id) : null;
};

export const requireProvider = async (id, model) => {
	const provider = await findAvailableProvider(id);
	if (!provider) {
		throw new ApiError(
			HTTP_STATUS.SERVICE_UNAVAILABLE,
			"This provider is unavailable. Choose another model to continue.",
		);
	}
	if (model && !isSupportedModel(provider.id, model)) {
		throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Model is not supported by the selected provider.");
	}
	if (model && !provider.models.some((item) => item.id === model)) {
		throw new ApiError(
			HTTP_STATUS.SERVICE_UNAVAILABLE,
			"This model is unavailable. Choose another model to continue.",
		);
	}
	return provider;
};
