import { Chat } from "./chat.model.js";

const acquireOperation = (chatId, userId, operationId, operationUntil) =>
	Chat.findOneAndUpdate(
		{
			_id: chatId,
			user: userId,
			$or: [{ operationUntil: null }, { operationUntil: { $lte: new Date() } }],
		},
		{ $set: { operationId, operationUntil } },
		{ returnDocument: "after", timestamps: false },
	);

const renewOperation = (chatId, operationId, operationUntil) =>
	Chat.updateOne({ _id: chatId, operationId }, { $set: { operationUntil } }, { timestamps: false });

const releaseOperation = (chatId, operationId) =>
	Chat.updateOne(
		{ _id: chatId, operationId },
		{ $unset: { operationId: 1, operationUntil: 1 } },
		{ timestamps: false },
	);

const hasActiveOperation = (chatId) =>
	Chat.exists({ _id: chatId, operationUntil: { $gt: new Date() } });

const create = async (chatData) => {
	return Chat.create(chatData);
};

const findById = async (chatId) => {
	return Chat.findById(chatId);
};

// A history request may read the old model just before the owner picks a new one.
const migrateModel = async (chat, model) => {
	const migrated = await Chat.findOneAndUpdate(
		{ _id: chat._id, provider: chat.provider, model: chat.model },
		{ $set: { model } },
		{ returnDocument: "after", timestamps: false },
	);
	return migrated ?? findById(chat._id);
};

const findChats = async ({ filters, sort, skip, limit }) => {
	return Chat.find(filters).sort(sort).skip(skip).limit(limit).lean();
};

const countChats = async (filters) => {
	return Chat.countDocuments(filters);
};

const updateById = async (chatId, data) => {
	return Chat.findByIdAndUpdate(chatId, data, {
		returnDocument: "after",
		runValidators: true,
	});
};

const deleteById = async (chatId) => {
	return Chat.findByIdAndDelete(chatId);
};

const updateChatActivity = async (chatId, lastMessageId, lastMessageAt, title) => {
	return Chat.updateOne(
		{ _id: chatId },
		{
			$set: { lastMessage: lastMessageId, lastMessageAt, ...(title && { title }) },
			$inc: { messageCount: 1 },
		},
	);
};

const incrementTokenUsage = async (chatId, usage) => {
	return Chat.findByIdAndUpdate(
		chatId,
		{
			$inc: {
				"tokenUsage.prompt": usage.prompt ?? 0,
				"tokenUsage.completion": usage.completion ?? 0,
				"tokenUsage.total": usage.total ?? 0,
			},
		},
		{
			returnDocument: "after",
		},
	);
};

const invalidateSummary = (chatId) =>
	Chat.updateOne({ _id: chatId }, { $unset: { summary: 1 }, $inc: { historyVersion: 1 } });

const updateSummary = async (chatId, summary, tokenUsage, source) => {
	// A slow summary may finish after the user edits or deletes its source.
	return Chat.findOneAndUpdate(
		{ _id: chatId, ...source },
		{
			summary: {
				content: summary,
				updatedAt: new Date(),
				tokenUsage,
			},
		},
		{
			returnDocument: "after",
		},
	);
};

const syncMessageStats = async (chatId, messageCount, lastMessage, lastMessageAt) => {
	return Chat.findByIdAndUpdate(
		chatId,
		{
			messageCount,
			lastMessage,
			lastMessageAt,
		},
		{
			returnDocument: "after",
		},
	);
};

export const chatRepository = {
	acquireOperation,
	renewOperation,
	releaseOperation,
	hasActiveOperation,
	create,
	findById,
	migrateModel,
	findChats,
	countChats,
	updateById,
	deleteById,
	updateChatActivity,
	incrementTokenUsage,
	invalidateSummary,
	updateSummary,
	syncMessageStats,
};
