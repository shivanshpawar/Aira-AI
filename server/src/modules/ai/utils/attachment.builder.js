import { FILE_TYPES } from "../../files/file.constants.js";

import { imageHandler } from "./handlers/image.handler.js";
import { pdfHandler } from "./handlers/pdf.handler.js";
import { textHandler } from "./handlers/text.handler.js";
import { markdownHandler } from "./handlers/markdown.handler.js";

const handlers = {
	[FILE_TYPES.IMAGE]: imageHandler,
	[FILE_TYPES.DOCUMENT]: pdfHandler,
	[FILE_TYPES.TEXT]: textHandler,
	[FILE_TYPES.MARKDOWN]: markdownHandler,
};

const buildParts = async (message, signal) => {
	const parts = [];

	if (message.content?.trim()) {
		parts.push({
			text: message.content,
		});
	}

	for (const attachment of message.attachments || []) {
		signal?.throwIfAborted();
		const handler = handlers[attachment.fileType];

		// Unsupported persisted types are skipped so one bad attachment cannot block the chat.
		if (!handler) {
			continue;
		}

		const handlerParts = await handler.buildParts(attachment, signal);

		parts.push(...handlerParts);
	}

	return parts;
};

export const buildGeminiContents = async (conversation, signal) => {
	const contents = [];

	for (const message of conversation) {
		contents.push({
			role: message.role,
			parts: await buildParts(message, signal),
		});
	}

	return contents;
};
