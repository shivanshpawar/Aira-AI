import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import mongoose from "mongoose";
import { AI_PROVIDER_MODELS, DEFAULT_GEMINI_MODEL } from "../src/modules/ai/ai.constants.js";

const executable = process.env.TEST_MONGOD;

async function startMongo(t) {
	const host = "127.0.0.1";
	const probe = createServer().listen(0, host);
	await once(probe, "listening");
	const { port } = probe.address();
	probe.close();
	await once(probe, "close");

	const parent = resolve(tmpdir());
	const dbPath = await mkdtemp(join(parent, "aira-test-"));
	const mongo = spawn(
		executable,
		[
			"--dbpath",
			dbPath,
			"--bind_ip",
			host,
			"--port",
			String(port),
			"--logpath",
			join(dbPath, "mongo.log"),
		],
		{ windowsHide: true, stdio: "ignore" },
	);
	t.after(async () => {
		await mongoose.disconnect();
		if (mongo.pid && mongo.exitCode === null && !mongo.signalCode) {
			const closed = once(mongo, "close");
			mongo.kill();
			await closed;
		}
		if (dirname(resolve(dbPath)) === parent && dbPath.startsWith(join(parent, "aira-test-"))) {
			await rm(dbPath, { recursive: true, maxRetries: 4, retryDelay: 200 });
		}
	});
	await once(mongo, "spawn");
	await mongoose.connect(`mongodb://${host}:${port}/aira_test`, {
		serverSelectionTimeoutMS: 15000,
	});
}

test(
	"chat, streaming and session lifecycle",
	{
		skip:
			!executable && "Set TEST_MONGOD to a local mongod executable for the HTTP integration test.",
		timeout: 60000,
	},
	async (t) => {
		Object.assign(process.env, {
			NODE_ENV: "test",
			CLIENT_URL: "http://localhost:5173",
			JWT_ACCESS_SECRET: "test-access",
			JWT_REFRESH_SECRET: "test-refresh",
			GEMINI_API_KEY: "test-only",
			GROQ_API_KEY: "test-only",
			IMAGEKIT_PUBLIC_KEY: "test-only",
			IMAGEKIT_PRIVATE_KEY: "test-only",
			IMAGEKIT_URL_ENDPOINT: "https://files.example.test",
		});
		await startMongo(t);
		const { default: app } = await import("../src/app.js");
		const { aiService } = await import("../src/modules/ai/ai.service.js");
		const { aiFactory } = await import("../src/modules/ai/ai.factory.js");
		for (const [id, models] of Object.entries(AI_PROVIDER_MODELS)) {
			t.mock.method(aiFactory.getProvider(id), "listModels", async () => models);
		}
		const { storageService } = await import("../src/services/storage/storage.service.js");
		const { fileRepository } = await import("../src/modules/files/file.repository.js");
		const { Chat } = await import("../src/modules/chat/chat.model.js");
		const { Message } = await import("../src/modules/messages/message.model.js");
		const { messageService } = await import("../src/modules/messages/message.service.js");
		const server = app.listen(0, "127.0.0.1");
		await once(server, "listening");
		t.after(() => server.close());
		const url = `http://127.0.0.1:${server.address().port}/api/v1`;
		const account = { name: "Fixture", email: "fixture@example.test", password: "test-password" };
		let token;
		let cookie;
		let fail = false;
		let cancel = false;
		let input;
		t.mock.method(storageService, "upload", async (file) => ({
			originalName: file.originalname,
			fileName: "sample.md",
			mimeType: file.mimetype,
			size: file.size,
			provider: "IMAGEKIT",
			providerFileId: "test-upload",
			url: "https://files.example.test/sample.md",
		}));
		t.mock.method(aiService, "generateResponse", async (messages) => {
			input = messages;
			if (fail) throw new Error("private provider detail");
			return { content: "Replacement", usage: { total: 3 } };
		});
		t.mock.method(aiService, "generateStream", async function* (messages, { signal }) {
			input = messages;
			yield { type: "token", content: "partial" };
			if (cancel) await once(signal, "abort");
			if (fail) throw new Error("private provider detail");
			yield { type: "token", content: " reply" };
			yield { type: "done", usage: null };
		});

		const request = (method, path, body) =>
			fetch(url + path, {
				method,
				headers: {
					...(token && { authorization: "Bearer " + token }),
					...(cookie && { cookie }),
					...(body && { "content-type": "application/json" }),
				},
				body: body && JSON.stringify(body),
			});
		const json = async (method, path, body, status = 200) => {
			const response = await request(method, path, body);
			const result = await response.json();
			assert.equal(response.status, status, path + " " + result.message);
			if (response.headers.has("set-cookie"))
				cookie = response.headers.get("set-cookie").split(";")[0];
			return result.data;
		};

		const preflight = await fetch(url + "/messages/stream", {
			method: "OPTIONS",
			headers: {
				origin: process.env.CLIENT_URL,
				"access-control-request-method": "POST",
				"access-control-request-headers": "content-type,authorization",
			},
		});
		assert.equal(preflight.status, 204);
		assert.equal(preflight.headers.get("access-control-allow-origin"), process.env.CLIENT_URL);
		assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
		assert.match(preflight.headers.get("access-control-allow-headers"), /authorization/i);
		assert.equal((await json("GET", "/health")).status, "healthy");
		await json("GET", "/chats/models", undefined, 401);
		const registered = await json("POST", "/auth/register", account, 201);
		assert.equal(registered.user.password, undefined);
		token = registered.accessToken;
		await json("POST", "/auth/register", account, 409);
		const firstCookie = cookie;
		token = (await json("POST", "/auth/refresh")).accessToken;
		const currentCookie = cookie;
		cookie = firstCookie;
		await json("POST", "/auth/refresh", undefined, 401);
		cookie = currentCookie;
		const firstToken = token;
		token = (
			await json("POST", "/auth/login", { email: account.email, password: account.password })
		).accessToken;
		await json("PATCH", "/users/me/password", {
			currentPassword: account.password,
			newPassword: "new-test-password",
		});
		const secondToken = token;
		const secondCookie = cookie;
		token = firstToken;
		await json("GET", "/users/me", undefined, 401);
		cookie = currentCookie;
		await json("POST", "/auth/refresh", undefined, 401);
		cookie = secondCookie;
		token = secondToken;
		assert.equal((await json("GET", "/users/me")).name, account.name);
		const profile = await json("PATCH", "/users/me", { name: "Updated Fixture" });
		assert.equal(profile.name, "Updated Fixture");
		assert.equal(profile.password, undefined);
		const { providers } = await json("GET", "/chats/models");
		assert.deepEqual(
			providers.map(({ id }) => id),
			["GROQ", "GEMINI"],
		);
		assert.equal(providers[1].defaultModel, DEFAULT_GEMINI_MODEL);
		const upload = new FormData();
		upload.append("file", new Blob(["# Notes"], { type: "text/plain" }), "notes.md");
		const uploaded = await fetch(url + "/files/upload", {
			method: "POST",
			headers: { authorization: "Bearer " + token },
			body: upload,
		});
		assert.equal(uploaded.status, 201);
		const { data: file } = await uploaded.json();
		assert.equal(file.fileType, "MARKDOWN");
		assert.equal(file.status, "READY");
		await json("PATCH", "/users/me", { avatarFileId: file._id }, 400);
		const cleanup = t.mock.method(storageService, "remove", async () => {});
		const insert = t.mock.method(fileRepository, "createFile", async () => {
			throw new Error("Database unavailable");
		});
		const failedUpload = await fetch(url + "/files/upload", {
			method: "POST",
			headers: { authorization: "Bearer " + token },
			body: upload,
		});
		assert.equal(failedUpload.status, 500);
		assert.deepEqual(cleanup.mock.calls[0].arguments, ["test-upload", "IMAGEKIT"]);
		insert.mock.restore();
		const chat = await json("POST", "/chats", {}, 201);
		const chatPath = "/chats/" + chat._id;
		await Chat.updateOne({ _id: chat._id }, { provider: "GEMINI", model: "retired-model" });
		assert.equal((await json("GET", chatPath)).model, DEFAULT_GEMINI_MODEL);
		await json("PATCH", chatPath, { model: "retired-model" }, 400);
		await json("PATCH", chatPath, { provider: "GROQ", model: DEFAULT_GEMINI_MODEL }, 400);
		assert.equal((await json("PATCH", chatPath, { provider: "GROQ" })).model, chat.model);
		const history = () => json("GET", "/messages/" + chat._id);
		const body = { chatId: chat._id, content: "First question" };
		await json("POST", "/messages/stream", { ...body, attachments: [file._id] }, 400);
		assert.equal((await history()).length, 0);

		const stream = await request("POST", "/messages/stream", body);
		assert.match(stream.headers.get("content-type"), /text\/event-stream/);
		const events = (await stream.text())
			.trim()
			.split("\n\n")
			.map((frame) => JSON.parse(frame.slice(6)));
		assert.deepEqual(
			events.map(({ type }) => type),
			["chunk", "chunk", "done"],
		);
		const [prompt, reply] = await history();
		assert.equal((await json("GET", chatPath)).operationId, undefined);
		assert.equal(reply.replyTo, prompt._id);
		assert.equal(reply.content, "partial reply");
		assert.equal((await json("GET", chatPath)).title, "First question");
		const anotherUser = await json(
			"POST",
			"/auth/register",
			{ ...account, email: "other@example.test" },
			201,
		);
		token = anotherUser.accessToken;
		await json("GET", chatPath, undefined, 403);
		await json("POST", "/messages/stream", body, 403);
		await json("DELETE", "/messages/" + reply._id, undefined, 403);
		await json("POST", "/auth/logout");
		token = secondToken;
		cookie = secondCookie;
		assert.equal((await history()).length, 2);

		fail = true;
		await json("POST", "/messages/" + reply._id + "/regenerate", undefined, 502);
		assert.equal((await history())[1].content, reply.content);
		fail = false;
		await json("POST", "/messages/" + reply._id + "/regenerate");
		assert.equal((await history())[1].content, "Replacement");
		await messageService.generateConversationSummary(chat._id);
		assert.equal((await json("GET", chatPath)).summary.content, "Replacement");
		await json("PUT", "/messages/" + prompt._id, { content: "Edited" });
		assert.deepEqual(
			input.map((message) => message.content),
			["Edited"],
		);
		assert.equal((await json("GET", chatPath)).messageCount, 2);

		fail = true;
		const failed = await request("POST", "/messages/stream", body);
		assert.match(await failed.text(), /"type":"error"/);
		const last = (await history()).at(-1);
		assert.equal(last.status, "FAILED");
		assert.doesNotMatch(last.metadata.error.message, /private/);
		fail = false;
		const retry = await request("POST", "/messages/" + last._id + "/retry/stream");
		assert.match(await retry.text(), /"type":"done"/);
		assert.equal(input.at(-1).content, body.content);
		cancel = true;
		const open = await request("POST", "/messages/stream", body);
		const reader = open.body.getReader();
		await reader.read();
		await json("PATCH", chatPath, { title: "Locked" }, 409);
		await reader.cancel();
		let cancelled;
		for (let attempt = 0; attempt < 50; attempt++) {
			cancelled = (await history()).at(-1);
			if (cancelled?.status === "CANCELLED") break;
			await new Promise((resolve) => setTimeout(resolve, 40));
		}
		assert.equal(cancelled.status, "CANCELLED");
		assert.equal(cancelled.content, "partial");
		await json("DELETE", "/messages/" + cancelled.replyTo);
		await json("POST", "/messages/" + cancelled._id + "/retry/stream", undefined, 400);
		await Message.updateOne({ _id: cancelled._id }, { status: "GENERATING" });
		await Chat.updateOne({ _id: chat._id }, { operationUntil: new Date(0), operationId: "old" });
		const interrupted = (await history()).at(-1);
		assert.equal(interrupted.status, "FAILED");
		assert.equal(interrupted.metadata.error.code, "AI_INTERRUPTED");
		cancel = false;
		await json("PATCH", chatPath + "/rename", { title: "Saved notes" });
		assert.equal((await json("PATCH", chatPath + "/pin")).isPinned, true);
		assert.equal((await json("GET", "/chats?search=notes&isPinned=true")).items.length, 1);
		for (const provider of providers) {
			for (const { id: model } of provider.models) {
				await json("PATCH", chatPath, { provider: provider.id, model });
				const next = await request("POST", "/messages/stream", body);
				assert.match(await next.text(), /"type":"done"/);
				const answer = (await history()).at(-1);
				assert.equal(answer.model, model);
				assert.equal(answer.provider, provider.id);
				assert.equal(answer.status, "COMPLETED");
			}
		}
		const attachmentReply = await json(
			"POST",
			"/messages",
			{ ...body, attachments: [file._id] },
			201,
		);
		assert.equal(attachmentReply.assistantMessage.status, "COMPLETED");
		assert.equal(input.at(-1).attachments[0]._id.toString(), file._id);
		await json("PATCH", chatPath + "/archive");
		assert.equal((await json("GET", "/chats/archived")).items.length, 1);
		await json("DELETE", chatPath);
		assert.equal(await Chat.countDocuments(), 0);
		await json("POST", "/auth/logout");
		await json("GET", "/users/me", undefined, 401);
		cookie = secondCookie;
		await json("POST", "/auth/refresh", undefined, 401);
		await json("POST", "/auth/logout");
		await json("POST", "/auth/login", { email: account.email, password: account.password }, 401);
		const signedIn = await json("POST", "/auth/login", {
			email: account.email.toUpperCase(),
			password: "new-test-password",
		});
		assert.equal(signedIn.user.password, undefined);
		token = signedIn.accessToken;
		const rotations = await Promise.all([
			request("POST", "/auth/refresh"),
			request("POST", "/auth/refresh"),
		]);
		assert.deepEqual(rotations.map(({ status }) => status).sort(), [200, 401]);
		const success = rotations.find((response) => response.ok);
		cookie = success.headers.get("set-cookie").split(";")[0];
		token = (await success.json()).data.accessToken;
		assert.equal((await json("GET", "/users/me")).name, "Updated Fixture");
		await json("POST", "/auth/logout");
		await mongoose.disconnect();
		await json("GET", "/health", undefined, 503);
	},
);
