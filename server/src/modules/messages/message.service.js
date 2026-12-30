import { chatService } from "../chat/chat.service.js";
import { chatRepository } from "../chat/chat.repository.js";
import { messageRepository } from "./message.repository.js";
import { MESSAGE_ROLES, MESSAGE_STATUS } from "../../shared/constants/message.js";
import { ApiError } from "../../shared/errors/ApiError.js";
import { HTTP_STATUS } from "../../shared/constants/httpStatus.js";
import { aiService } from "../ai/ai.service.js";
import { AI_CONTEXT, AI_PROVIDERS, DEFAULT_MODEL, DEFAULT_PROVIDER } from "../ai/ai.constants.js";
import { buildConversation } from "../ai/conversation.builder.js";
import { summaryService } from "../ai/services/summary.service.js";
import { AICancelledError } from "../ai/errors/ai-cancelled.error.js";
import { fileService } from "../files/file.service.js";
import { AIProviderError } from "../ai/errors/ai-error.js";
import { normalizeAIError } from "../ai/utils/ai-error.js";
import { createAIResponse } from "../ai/utils/ai-response.js";
import { requireProvider } from "../ai/model-catalog.js";

// Track background jobs per chat so concurrent responses do not create duplicate summaries.
const activeSummaryGenerations = new Set();

const verifyAttachmentsForChat = async (userId, chat, attachments) => {
	await requireProvider(chat.provider, chat.model);
	if (attachments.length && chat.provider !== AI_PROVIDERS.GEMINI) {
		throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Choose Gemini to use attachments.");
	}
	await fileService.verifyOwnership(userId, attachments);
};

const createMessage = async (chat, data) => {
	const message = await messageRepository.createMessage({ chat: chat._id, ...data });
	await chatService.updateChatActivity(
		chat,
		message,
		data.role === MESSAGE_ROLES.USER ? data.content : null,
	);
	return message;
};

const readStream = async (conversation, options, onToken) => {
	const stream = await aiService.generateStream(conversation, options);
	let content = "";
	for await (const event of stream) {
		if (options.signal?.aborted) throw new AICancelledError();
		if (event.type === "error") throw event.error;
		if (event.type === "done") {
			return createAIResponse({ content, usage: event.usage, finishReason: event.finishReason });
		}
		if (event.type === "token" && event.content) {
			content += event.content;
			await onToken(event.content);
		}
	}
	throw new AIProviderError({
		message: "The response ended early. Please retry.",
		retryable: true,
	});
};

// Sends, edits and retries share one history builder and one persistence path.
// A regeneration replaces the existing answer only after a successful response.
const generate = async (chat, prompt, { callbacks, signal, replace } = {}) => {
	const chatId = chat._id;
	const { provider, model } = chat;
	const options = { provider, model, systemPrompt: chat.systemPrompt ?? undefined, signal };
	const started = Date.now();
	const history = await messageRepository.findMessagesByChat(chatId);
	const conversation = buildConversation(
		replace ? history.slice(0, -1) : history,
		replace ? "" : chat.summary?.content,
		provider === AI_PROVIDERS.GROQ ? AI_CONTEXT.GROQ_CONTEXT_TOKENS : AI_CONTEXT.MAX_CONTEXT_TOKENS,
	);

	const assistant =
		replace ??
		(await createMessage(chat, {
			user: chat.user,
			role: MESSAGE_ROLES.ASSISTANT,
			replyTo: prompt._id,
			provider,
			model,
			status: MESSAGE_STATUS.GENERATING,
		}));

	let partial = "";
	let response;
	try {
		if (signal?.aborted) throw new AICancelledError();
		response = callbacks
			? await readStream(conversation, options, (text) => {
					partial += text;
					return callbacks.onToken?.(text);
				})
			: await aiService.generateResponse(conversation, options);
		if (signal?.aborted) throw new AICancelledError();
	} catch (cause) {
		const error = signal?.aborted ? new AICancelledError() : normalizeAIError(cause, { provider });
		if (!replace) {
			const cancelled = error instanceof AICancelledError;
			await messageRepository.updateMessageStatus(
				assistant._id,
				cancelled ? MESSAGE_STATUS.CANCELLED : MESSAGE_STATUS.FAILED,
				{
					content: partial,
					"metadata.finishReason": cancelled ? "cancelled" : "error",
					"metadata.latency": Date.now() - started,
					"metadata.error": {
						code: error.code,
						message: error.message,
						retryable: error.retryable,
					},
				},
			);
		}
		throw error;
	}

	if (replace) await chatRepository.invalidateSummary(chatId);
	const assistantMessage = await messageRepository.updateMessageStatus(
		assistant._id,
		MESSAGE_STATUS.COMPLETED,
		{
			provider,
			model,
			replyTo: prompt._id,
			content: response.content,
			tokenUsage: response.usage,
			"metadata.finishReason": response.finishReason,
			"metadata.latency": Date.now() - started,
		},
	);

	await chatService.incrementTokenUsage(chatId, response.usage);
	triggerConversationSummary(chatId, options);
	return { userMessage: prompt, assistantMessage };
};

const sendUserMessage = (userId, chatId, content, attachments = [], options = {}) =>
	chatService.withChatMutationLock(chatId, userId, async (chat) => {
		await verifyAttachmentsForChat(userId, chat, attachments);

		const prompt = await createMessage(chat, {
			user: userId,
			role: MESSAGE_ROLES.USER,
			content,
			attachments,
			status: MESSAGE_STATUS.COMPLETED,
		});

		options.callbacks?.onStart?.();
		return generate(chat, prompt, options);
	});

const streamMessage = (userId, chatId, content, callbacks = {}, attachments = [], signal) =>
	sendUserMessage(userId, chatId, content, attachments, { callbacks, signal });

const getMessagesByChat = async (userId, chatId) => {
	await chatService.verifyChatAccess(chatId, userId);
	const history = await messageRepository.findMessagesByChat(chatId);
	const pending = history.filter(({ status }) => status === MESSAGE_STATUS.GENERATING);
	if (pending.length && !(await chatRepository.hasActiveOperation(chatId))) {
		// A server restart can leave a placeholder without a running stream.
		// The status condition protects a reply completed during this read.
		await Promise.all(pending.map(({ _id }) => messageRepository.failInterrupted(_id)));
		return messageRepository.findMessagesByChat(chatId);
	}
	return history;
};

const findMessage = async (messageId) => {
	const message = await messageRepository.findMessageById(messageId);
	if (!message) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Message not found.");
	return message;
};

const withMessage = async (userId, messageId, work) => {
	const { chat: chatId } = await findMessage(messageId);
	return chatService.withChatMutationLock(chatId, userId, async (chat) => {
		// The message may have been removed before the lock was acquired.
		return work(chat, await findMessage(messageId));
	});
};

const getPrompt = async (chat, message, retry) => {
	const statuses = retry
		? [MESSAGE_STATUS.FAILED, MESSAGE_STATUS.CANCELLED]
		: [MESSAGE_STATUS.COMPLETED];
	const latest = await messageRepository.findLastMessageByChat(chat._id);
	if (
		message.role !== MESSAGE_ROLES.ASSISTANT ||
		!statuses.includes(message.status) ||
		latest?._id.toString() !== message._id.toString()
	) {
		throw new ApiError(
			HTTP_STATUS.BAD_REQUEST,
			retry
				? "Only the latest failed or cancelled response can be retried."
				: "Only the latest completed response can be regenerated.",
		);
	}

	// Older messages predate replyTo. Never substitute a different prompt
	// when the original prompt of a linked answer has been deleted.
	const prompt = await messageRepository.findPreviousUserMessage(
		chat._id,
		message.createdAt,
		message._id,
	);
	if (!prompt || (message.replyTo && message.replyTo.toString() !== prompt._id.toString())) {
		throw new ApiError(HTTP_STATUS.BAD_REQUEST, "The original message was deleted.");
	}

	await verifyAttachmentsForChat(chat.user, chat, prompt.attachments ?? []);
	return prompt;
};

const regenerateResponse = (userId, messageId) =>
	withMessage(userId, messageId, async (chat, message) => {
		const prompt = await getPrompt(chat, message, false);
		return generate(chat, prompt, { replace: message });
	});

const retryStreamMessage = (userId, messageId, callbacks = {}, signal) =>
	withMessage(userId, messageId, async (chat, message) => {
		const prompt = await getPrompt(chat, message, true);
		callbacks.onStart?.();
		return generate(chat, prompt, { callbacks, signal });
	});

const editMessage = (userId, messageId, content, attachments = []) =>
	withMessage(userId, messageId, async (chat, message) => {
		if (message.role !== MESSAGE_ROLES.USER) {
			throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Only user messages can be edited.");
		}
		await verifyAttachmentsForChat(userId, chat, attachments);
		await chatRepository.invalidateSummary(chat._id);
		const prompt = await messageRepository.updateMessage(messageId, { content, attachments });
		await messageRepository.deleteMessagesAfter(chat._id, message.createdAt, message._id);
		await syncChatMessageStats(chat._id);
		chat.summary = undefined;
		return generate(chat, prompt);
	});

const deleteMessage = (userId, messageId) =>
	withMessage(userId, messageId, async (chat) => {
		await chatRepository.invalidateSummary(chat._id);
		const deleted = await messageRepository.deleteMessage(messageId);
		await syncChatMessageStats(chat._id);
		return deleted;
	});

const generateConversationSummary = async (chatId, aiOptions = {}) => {
	const chat = await chatRepository.findById(chatId);
	if (!chat) return null;
	const history = await messageRepository.findMessagesByChat(chatId);
	const response = await summaryService.summarizeConversation(history, {
		provider: aiOptions.provider ?? chat.provider ?? DEFAULT_PROVIDER,
		model: aiOptions.model ?? chat.model ?? DEFAULT_MODEL,
	});
	const updated = await chatService.incrementTokenUsage(chatId, response.usage);
	if (!updated) return null;

	const saved = await chatRepository.updateSummary(
		chatId,
		response.content,
		updated.tokenUsage.total,
		{
			messageCount: history.length,
			lastMessage: history.at(-1)?._id ?? null,
			historyVersion: chat.historyVersion || { $in: [0, null] },
		},
	);
	return saved ? response.content : null;
};

const triggerConversationSummary = (chatId, aiOptions) => {
	const key = chatId.toString();

	if (activeSummaryGenerations.has(key)) {
		return;
	}

	activeSummaryGenerations.add(key);

	void (async () => {
		const shouldSummarize = await chatService.shouldGenerateSummary(chatId);

		if (shouldSummarize) {
			await generateConversationSummary(chatId, aiOptions);
		}
	})()
		.catch(() => {
			console.error("Conversation summary generation failed.");
		})
		.finally(() => {
			activeSummaryGenerations.delete(key);
		});
};

const syncChatMessageStats = async (chatId) => {
	const [messageCount, lastMessage] = await Promise.all([
		messageRepository.countMessagesByChat(chatId),
		messageRepository.findLastMessageByChat(chatId),
	]);

	return chatRepository.syncMessageStats(
		chatId,
		messageCount,
		lastMessage?._id ?? null,
		lastMessage?.createdAt ?? null,
	);
};

export const messageService = {
	sendUserMessage,
	regenerateResponse,
	editMessage,
	streamMessage,
	retryStreamMessage,
	getMessagesByChat,
	deleteMessage,
	generateConversationSummary,
};
