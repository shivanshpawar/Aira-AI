import { AICancelledError } from "../errors/ai-cancelled.error.js";
import { AIProviderError } from "../errors/ai-error.js";

export const isProviderAuthError = (error) => {
	const status = error?.status ?? error?.statusCode ?? error?.response?.status;
	return (
		status === 401 ||
		status === 403 ||
		(status === 400 && /API_KEY_INVALID|invalid api key|api key not valid/i.test(error?.message))
	);
};

export const normalizeAIError = (error, { provider = null } = {}) => {
	// Preserve application errors so their retry behavior and safe message are not replaced.
	if (error instanceof AICancelledError) {
		return error;
	}

	if (error instanceof AIProviderError) {
		return error;
	}

	// Different HTTP clients name aborts differently, but callers need one cancellation type.
	if (
		error?.name === "AbortError" ||
		error?.code === "ABORT_ERR" ||
		error?.code === "ERR_ABORTED"
	) {
		return new AICancelledError("AI generation was cancelled.");
	}

	// Providers expose status codes through different error shapes.
	const status = error?.status ?? error?.statusCode ?? error?.response?.status ?? null;

	if (status === 429 || error?.code === "RATE_LIMITED") {
		return new AIProviderError({
			message: "AI provider rate limit exceeded.",
			provider,
			code: "AI_RATE_LIMITED",
			statusCode: 429,
			retryable: true,
			cause: error,
		});
	}

	if (isProviderAuthError(error)) {
		return new AIProviderError({
			message: "The provider denied access. Choose another model or check the server API key.",
			provider,
			code: "AI_AUTHENTICATION_ERROR",
			statusCode: 502,
			retryable: false,
			cause: error,
		});
	}

	if (status === 404 || error?.error?.error?.code === "model_decommissioned") {
		return new AIProviderError({
			message: "This model is no longer available. Choose another model.",
			provider,
			code: "AI_MODEL_UNAVAILABLE",
			statusCode: 503,
			cause: error,
		});
	}

	if ([500, 502, 503].includes(status)) {
		return new AIProviderError({
			message: "The model is temporarily unavailable. Retry or choose another model.",
			provider,
			code: "AI_UNAVAILABLE",
			statusCode: 503,
			retryable: true,
			cause: error,
		});
	}

	if (
		error?.code === "ETIMEDOUT" ||
		error?.code === "ECONNABORTED" ||
		error?.name === "TimeoutError"
	) {
		return new AIProviderError({
			message: "AI provider request timed out.",
			provider,
			code: "AI_TIMEOUT",
			statusCode: 504,
			retryable: true,
			cause: error,
		});
	}

	// Do not pass an unexpected provider message directly to the API client.
	return new AIProviderError({
		message: "AI provider request failed.",
		provider,
		code: "AI_PROVIDER_ERROR",
		statusCode: 502,
		retryable: false,
		cause: error,
	});
};
