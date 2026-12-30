import assert from "node:assert/strict";
import test from "node:test";
import {
	AI_PROVIDER_MODELS,
	DEFAULT_GEMINI_MODEL,
	DEFAULT_MODEL,
} from "../src/modules/ai/ai.constants.js";

Object.assign(process.env, {
	NODE_ENV: "test",
	GROQ_API_KEY: "test-only",
	GEMINI_API_KEY: "test-only",
});
const { aiService } = await import("../src/modules/ai/ai.service.js");
const { aiFactory } = await import("../src/modules/ai/ai.factory.js");
const { getModelCatalog, requireProvider } = await import("../src/modules/ai/model-catalog.js");
const { resolveConfig } = await import("../src/modules/ai/config/config.resolver.js");
const groq = aiFactory.getProvider("GROQ");
const gemini = aiFactory.getProvider("GEMINI");

test("the catalog shares discovery, excludes inaccessible models and recovers after key changes", async (t) => {
	const warnings = t.mock.method(console, "warn", () => {});
	const clock = t.mock.method(Date, "now", () => 1000);
	const list = t.mock.method(groq, "listModels", async () => {
		throw Object.assign(new Error("rejected"), { status: 401 });
	});
	const onlyModel = "gemini-3.1-flash-lite";
	const google = t.mock.method(gemini, "listModels", async () => [onlyModel, "unknown-model"]);
	const [catalog, selection] = await Promise.all([getModelCatalog(), requireProvider()]);
	assert.equal(list.mock.callCount(), 1);
	assert.equal(warnings.mock.callCount(), 1);
	assert.equal(google.mock.callCount(), 1);
	assert.deepEqual(
		catalog.providers.map(({ id }) => id),
		["GEMINI"],
	);
	assert.deepEqual(
		selection.models.map(({ id }) => id),
		[onlyModel],
	);
	assert.equal(selection.defaultModel, onlyModel);
	await assert.rejects(requireProvider("GROQ", DEFAULT_MODEL), { statusCode: 503 });
	await assert.rejects(requireProvider("GEMINI", DEFAULT_GEMINI_MODEL), { statusCode: 503 });

	clock.mock.mockImplementation(() => 100000);
	list.mock.mockImplementation(async () => AI_PROVIDER_MODELS.GROQ);
	google.mock.mockImplementation(async () => AI_PROVIDER_MODELS.GEMINI);
	const { providers } = await getModelCatalog();
	assert.deepEqual(
		providers.map(({ defaultModel }) => defaultModel),
		[DEFAULT_MODEL, DEFAULT_GEMINI_MODEL],
	);
	assert.equal(resolveConfig({ provider: "GEMINI" }).model, DEFAULT_GEMINI_MODEL);
	await assert.rejects(requireProvider("GROQ", DEFAULT_GEMINI_MODEL), { statusCode: 400 });
});

const collect = async (signal) => {
	const stream = aiService.generateStream([{ role: "user", content: "Hi" }], {
		provider: "GEMINI",
		signal,
	});
	return Array.fromAsync(stream);
};

test("one transient failure before the first chunk can be retried", async (t) => {
	let attempts = 0;
	t.mock.method(gemini, "generateStream", async function* () {
		if (++attempts === 1) throw Object.assign(new Error(), { status: 503 });
		yield { type: "token", content: "hello" };
		yield { type: "done" };
	});
	assert.deepEqual(
		(await collect()).map(({ type }) => type),
		["token", "done"],
	);
	assert.equal(attempts, 2);
});

test("a partial reply, denied request, rate limit or cancellation cannot replay a prompt", async (t) => {
	const request = t.mock.method(gemini, "generateStream", async function* () {
		yield { type: "token", content: "partial" };
		throw Object.assign(new Error(), { status: 503 });
	});
	await assert.rejects(collect(), { code: "AI_UNAVAILABLE" });
	request.mock.mockImplementation(async () => {
		throw Object.assign(new Error("API key not valid"), { status: 400 });
	});
	await assert.rejects(collect(), { code: "AI_AUTHENTICATION_ERROR" });
	request.mock.mockImplementation(async () => {
		throw Object.assign(new Error(), { status: 429 });
	});
	await assert.rejects(collect(), { code: "AI_RATE_LIMITED" });
	await assert.rejects(collect(AbortSignal.abort()), { code: "AI_GENERATION_CANCELLED" });
	assert.equal(request.mock.callCount(), 3);
});
