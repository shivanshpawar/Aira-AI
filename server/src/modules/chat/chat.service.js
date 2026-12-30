import { randomUUID } from "node:crypto";
import { setInterval, clearInterval } from "node:timers";
import { chatRepository } from "./chat.repository.js";
import { messageRepository } from "../messages/message.repository.js";
import { AI_CONTEXT, isSupportedModel } from "../ai/ai.constants.js";
import { findAvailableProvider, getDefaultModel, requireProvider } from "../ai/model-catalog.js";
import { ApiError } from "../../shared/errors/ApiError.js";
import { HTTP_STATUS } from "../../shared/constants/httpStatus.js";
import { generateChatTitle } from "../../shared/utils/titleGenerator.js";
import { QueryBuilder } from "../../shared/utils/queryBuilder.js";
import { normalizeTokenUsage } from "../ai/utils/token-usage.js";

const SUMMARY_INTERVAL = 20000;

// MongoDB serializes writers across API instances. Renew long generations
// and let an abandoned operation expire if its process dies.
const LEASE_MS = 90000;
const nextExpiry = () => new Date(Date.now() + LEASE_MS);

const withChatMutationLock = async (chatId, userId, work) => {
	const operationId = randomUUID();
	const chat = await chatRepository.acquireOperation(chatId, userId, operationId, nextExpiry());
	if (!chat) {
		await verifyChatAccess(chatId, userId);
		throw new ApiError(HTTP_STATUS.CONFLICT, "Another operation is in progress for this chat.");
	}

	const timer = setInterval(() => {
		chatRepository
			.renewOperation(chatId, operationId, nextExpiry())
			.catch(() => console.error("Could not renew chat operation."));
	}, LEASE_MS / 3);
	timer.unref();

	try {
		return await work(await ensureSupportedModel(chat));
	} finally {
		clearInterval(timer);
		await chatRepository.releaseOperation(chatId, operationId);
	}
};

const createChat = async (userId, data) => {
	const { id: provider, defaultModel } = await requireProvider(data.provider, data.model);
	const model = data.model ?? defaultModel;

	return chatRepository.create({
		user: userId,
		title: "New Chat",
		provider,
		model,
	});
};

const getChatsWithArchiveStatus = async (userId, query = {}, isArchived = false) => {
	const builder = new QueryBuilder(query)
		.search()
		.filter("provider")
		.filter("model")
		.filter("isPinned")
		.paginate()
		.sort()
		.build();

	builder.filters.user = userId;
	builder.filters.isArchived = isArchived;

	// Fetch the current page and its total concurrently; neither query depends on the other.
	const [items, totalItems] = await Promise.all([
		chatRepository.findChats(builder),
		chatRepository.countChats(builder.filters),
	]);

	return {
		items,
		pagination: {
			page: builder.page,
			limit: builder.limit,
			totalItems,
			totalPages: Math.ceil(totalItems / builder.limit),
			hasNextPage: builder.page * builder.limit < totalItems,
			hasPreviousPage: builder.page > 1,
		},
	};
};

const getChats = (userId, query) => {
	return getChatsWithArchiveStatus(userId, query, false);
};

const getArchivedChats = (userId, query) => {
	return getChatsWithArchiveStatus(userId, query, true);
};

const getChatById = async (chatId, userId) => {
	return verifyChatAccess(chatId, userId);
};

const applyUpdates = async (chat, updates) => {
	const provider = updates.provider ?? chat.provider;
	let model = updates.model;
	if (updates.provider || model) {
		const selection = await requireProvider(provider, model);
		if (!model && provider !== chat.provider) model = selection.defaultModel;
	}

	// Keep this allow-list to prevent callers from changing ownership or internal counters.
	const allowedUpdates = Object.fromEntries(
		Object.entries({
			title: updates.title,
			isPinned: updates.isPinned,
			isArchived: updates.isArchived,
			provider: updates.provider,
			model,
		}).filter(([, value]) => value !== undefined),
	);

	if (!Object.keys(allowedUpdates).length) {
		throw new ApiError(HTTP_STATUS.BAD_REQUEST, "At least one chat field is required.");
	}

	const updatedChat = await chatRepository.updateById(chat._id, allowedUpdates);

	if (!updatedChat) {
		throw new ApiError(HTTP_STATUS.NOT_FOUND, "Chat not found.");
	}

	return updatedChat;
};

const updateChat = (chatId, userId, updates) =>
	withChatMutationLock(chatId, userId, async (chat) => {
		return applyUpdates(chat, updates);
	});

const deleteChat = async (chatId, userId) => {
	return withChatMutationLock(chatId, userId, async () => {
		// Messages have no database cascade, so remove them before deleting their chat.
		await messageRepository.deleteMessagesByChat(chatId);

		return chatRepository.deleteById(chatId);
	});
};

const verifyChatAccess = async (chatId, userId) => {
	const chat = await chatRepository.findById(chatId);

	if (!chat) {
		throw new ApiError(HTTP_STATUS.NOT_FOUND, "Chat not found.");
	}

	if (chat.user.toString() !== userId.toString()) {
		// Ownership is checked in the service so every caller gets the same protection.
		throw new ApiError(HTTP_STATUS.FORBIDDEN, "You don't have access to this chat.");
	}

	return ensureSupportedModel(chat);
};

const ensureSupportedModel = async (chat) => {
	// Retired model IDs can exist on chats created before a provider catalog changed.
	// Move them to their provider's current default when their owner next opens or uses the chat.
	if (!isSupportedModel(chat.provider, chat.model)) {
		const provider = await findAvailableProvider(chat.provider);
		const updated = await chatRepository.migrateModel(
			chat,
			provider?.defaultModel ?? getDefaultModel(chat.provider),
		);
		if (!updated) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Chat not found.");
		return updated;
	}

	return chat;
};

const updateChatActivity = (chat, message, prompt) => {
	// The caller already holds the chat lock and has the current title.
	const title = prompt && chat.title === "New Chat" ? generateChatTitle(prompt) : undefined;
	return chatRepository.updateChatActivity(chat._id, message._id, message.createdAt, title);
};

const renameChat = async (chatId, userId, title) => {
	return updateChat(chatId, userId, { title });
};

const toggleFlag = (chatId, userId, field) =>
	withChatMutationLock(chatId, userId, async (chat) => {
		return applyUpdates(chat, { [field]: !chat[field] });
	});

const togglePin = (chatId, userId) => toggleFlag(chatId, userId, "isPinned");
const toggleArchive = (chatId, userId) => toggleFlag(chatId, userId, "isArchived");

const incrementTokenUsage = async (chatId, usage) => {
	if (!usage) return;

	// Provider usage may be incomplete or malformed; normalize before incrementing persisted totals.
	return chatRepository.incrementTokenUsage(chatId, normalizeTokenUsage(usage));
};

const shouldGenerateSummary = async (chatId) => {
	const chat = await chatRepository.findById(chatId);

	if (!chat) {
		return false;
	}

	const totalTokens = chat.tokenUsage?.total ?? 0;

	const summaryTokens = chat.summary?.tokenUsage ?? 0;

	// The first summary waits for the larger threshold; later summaries only cover new usage.
	if (!chat.summary?.updatedAt) {
		return totalTokens >= AI_CONTEXT.SUMMARY_THRESHOLD;
	}

	return totalTokens >= summaryTokens + SUMMARY_INTERVAL;
};

export const chatService = {
	createChat,
	getChats,
	getArchivedChats,
	getChatById,
	updateChat,
	deleteChat,
	verifyChatAccess,
	updateChatActivity,
	renameChat,
	togglePin,
	toggleArchive,
	incrementTokenUsage,
	shouldGenerateSummary,
	withChatMutationLock,
};
