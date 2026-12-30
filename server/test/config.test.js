import assert from "node:assert/strict";
import test from "node:test";
import { normalizeTokenUsage } from "../src/modules/ai/utils/token-usage.js";
import { buildConversation } from "../src/modules/ai/conversation.builder.js";
import { sendMessageSchema } from "../src/modules/messages/message.validator.js";
import { generateChatTitle } from "../src/shared/utils/titleGenerator.js";
import { updateChatTitleSchema } from "../src/modules/chat/chat.validator.js";
import { AI_PROVIDER_MODELS, DEFAULT_GEMINI_MODEL } from "../src/modules/ai/ai.constants.js";

Object.assign(process.env, {
	NODE_ENV: "test",
	CLIENT_URL: "http://localhost:5173/",
	MONGODB_URI: "mongodb://127.0.0.1/unused",
	JWT_ACCESS_SECRET: "test-access",
	JWT_REFRESH_SECRET: "test-refresh",
	GROQ_API_KEY: "",
	GEMINI_API_KEY: "test-only",
	IMAGEKIT_PUBLIC_KEY: "",
	IMAGEKIT_PRIVATE_KEY: "",
	IMAGEKIT_URL_ENDPOINT: "",
});

const { env, validateEnv } = await import("../src/config/env.js");
const { getModelCatalog } = await import("../src/modules/ai/model-catalog.js");
const { aiFactory } = await import("../src/modules/ai/ai.factory.js");
const { chatService } = await import("../src/modules/chat/chat.service.js");
const { chatRepository } = await import("../src/modules/chat/chat.repository.js");
const { createRefreshCookieOptions } = await import("../src/shared/utils/cookies.js");

test("local and hosted sessions set explicit HTTP-only cookie attributes", () => {
	const local = createRefreshCookieOptions("development", 90000, "http://localhost:5173");
	assert.equal(local.httpOnly, true);
	assert.equal(local.sameSite, "lax");
	assert.equal(local.secure, false);
	assert.equal(local.path, "/");
	for (const mode of ["development", "production"]) {
		const hosted = createRefreshCookieOptions(mode, 90000, "https://app.example.test");
		assert.equal(hosted.httpOnly, true);
		assert.equal(hosted.sameSite, "none");
		assert.equal(hosted.partitioned, true);
		assert.equal(hosted.secure, true);
		assert.equal(hosted.maxAge, 90000);
	}
});

test("a single configured provider can start without upload credentials", async (t) => {
	await import("../src/app.js");
	validateEnv();
	assert.equal(env.CLIENT_URL, "http://localhost:5173");
	t.mock.method(
		aiFactory.getProvider("GEMINI"),
		"listModels",
		async () => AI_PROVIDER_MODELS.GEMINI,
	);
	const catalog = await getModelCatalog();
	assert.equal(catalog.uploadsEnabled, false);
	assert.deepEqual(
		catalog.providers.map(({ id }) => id),
		["GEMINI"],
	);
	assert.equal(catalog.providers[0].attachments, false);
	t.mock.method(chatRepository, "create", (chat) => chat);
	const chat = await chatService.createChat("owner", {});
	assert.equal(chat.provider, "GEMINI");
	assert.equal(chat.model, DEFAULT_GEMINI_MODEL);
	assert.equal(chat.model, catalog.providers[0].defaultModel);
	await assert.rejects(chatService.createChat("owner", { provider: "GROQ" }), { statusCode: 503 });
});

test("partial storage configuration fails at startup", (t) => {
	env.IMAGEKIT_PUBLIC_KEY = "only-one-setting";
	t.after(() => {
		env.IMAGEKIT_PUBLIC_KEY = "";
	});
	assert.throws(validateEnv, /IMAGEKIT_PRIVATE_KEY/);
});

test("a missing usage event does not discard the response", () => {
	assert.deepEqual(normalizeTokenUsage(null), { prompt: 0, completion: 0, total: 0 });
	assert.deepEqual(normalizeTokenUsage({ prompt: 3.9, completion: -2, total: 2 }), {
		prompt: 3,
		completion: 0,
		total: 3,
	});
});

test("failed, cancelled and generating messages stay out of provider history", () => {
	const history = ["FAILED", "CANCELLED", "GENERATING", "COMPLETED"].map((status) => ({
		status,
		role: "ASSISTANT",
		content: status,
	}));
	const result = buildConversation(history, "Earlier context");
	assert.deepEqual(
		result.map(({ role }) => role),
		["system", "assistant"],
	);
	assert.equal(result[1].content, "COMPLETED");
});

test("the same ObjectId in different casing is still one attachment", () => {
	const id = "ab".repeat(12);
	const { success } = sendMessageSchema.safeParse({
		body: { chatId: id, content: "Review", attachments: [id, id.toUpperCase()] },
		params: {},
		query: {},
	});
	assert.equal(success, false);
});

test("an automatically generated title fits the rename form and validator", () => {
	const title = generateChatTitle("a".repeat(140));
	assert.equal(title.length, 120);
	assert.ok(
		updateChatTitleSchema.safeParse({
			body: { title },
			params: { chatId: "a".repeat(24) },
			query: {},
		}).success,
	);
});

test("a failed operation releases only its own lock", async (t) => {
	let held;
	const chat = { provider: "GEMINI", model: DEFAULT_GEMINI_MODEL };
	t.mock.method(chatRepository, "acquireOperation", async (_chatId, _userId, id) => {
		held = id;
		return chat;
	});
	const release = t.mock.method(chatRepository, "releaseOperation", async () => {});
	await assert.rejects(
		chatService.withChatMutationLock("chat", "owner", async () => {
			throw new Error("test failure");
		}),
		/test failure/,
	);
	assert.deepEqual(release.mock.calls[0].arguments, ["chat", held]);
});
