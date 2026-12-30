import { asyncHandler } from "../../shared/utils/asyncHandler.js";
import { messageService } from "./message.service.js";
import { ApiResponse } from "./../../shared/responses/ApiResponse.js";
import { HTTP_STATUS } from "../../shared/constants/httpStatus.js";
import { AIProviderError } from "../ai/errors/ai-error.js";
import { clearInterval, setInterval } from "node:timers";

const getStreamErrorMessage = (error) => {
	return error instanceof AIProviderError ? error.message : "AI response generation failed.";
};

export const sendMessage = asyncHandler(async (req, res) => {
	const message = await messageService.sendUserMessage(
		req.auth.userId,
		req.validatedData.body.chatId,
		req.validatedData.body.content,
		req.validatedData.body.attachments,
	);

	return ApiResponse.success(res, HTTP_STATUS.CREATED, "Message sent successfully", message);
});

export const regenerateResponse = asyncHandler(async (req, res) => {
	const response = await messageService.regenerateResponse(
		req.auth.userId,
		req.validatedData.params.messageId,
	);

	return ApiResponse.success(res, HTTP_STATUS.OK, "Response regenerated successfully", response);
});

export const editMessage = asyncHandler(async (req, res) => {
	const response = await messageService.editMessage(
		req.auth.userId,
		req.validatedData.params.messageId,
		req.validatedData.body.content,
		req.validatedData.body.attachments,
	);

	return ApiResponse.success(res, HTTP_STATUS.OK, "Message edited successfully", response);
});

export const getMessages = asyncHandler(async (req, res) => {
	const messages = await messageService.getMessagesByChat(
		req.auth.userId,
		req.validatedData.params.chatId,
	);

	return ApiResponse.success(res, HTTP_STATUS.OK, "Messages fetched successfully", messages);
});

export const deleteMessage = asyncHandler(async (req, res) => {
	await messageService.deleteMessage(req.auth.userId, req.validatedData.params.messageId);

	return ApiResponse.success(res, HTTP_STATUS.OK, "Message deleted successfully");
});

// Keep normal HTTP errors until the prompt has been accepted. After that
// point the client receives exactly one terminal SSE event unless it leaves.
const streamResponse = (run) =>
	asyncHandler(async (req, res) => {
		const controller = new AbortController();
		const { signal } = controller;
		let heartbeat;
		res.once("close", () => {
			clearInterval(heartbeat);
			if (!res.writableEnded) controller.abort();
		});

		const write = (event) => {
			if (!signal.aborted && !res.writableEnded) {
				res.write(`data: ${JSON.stringify(event)}\n\n`);
			}
		};

		const callbacks = {
			onStart() {
				if (signal.aborted) return;
				res.set({
					"Content-Type": "text/event-stream; charset=utf-8",
					"Cache-Control": "no-cache, no-transform",
					"X-Accel-Buffering": "no",
				});
				res.flushHeaders();
				// Keep proxies from closing a quiet connection while the model is thinking.
				heartbeat = setInterval(() => {
					if (!signal.aborted && !res.writableEnded) res.write(": keep-alive\n\n");
				}, 15000);
				heartbeat.unref();
			},
			onToken: (content) => write({ type: "chunk", content }),
		};

		try {
			const { assistantMessage } = await run(req, callbacks, signal);
			write({ type: "done", messageId: assistantMessage._id });
		} catch (error) {
			if (signal.aborted) return;
			if (!res.headersSent) throw error;
			write({ type: "error", message: getStreamErrorMessage(error) });
		} finally {
			clearInterval(heartbeat);
		}

		if (!signal.aborted) res.end();
	});

export const streamMessage = streamResponse((req, callbacks, signal) => {
	const { chatId, content, attachments } = req.validatedData.body;
	return messageService.streamMessage(
		req.auth.userId,
		chatId,
		content,
		callbacks,
		attachments,
		signal,
	);
});

export const retryStreamMessage = streamResponse((req, callbacks, signal) =>
	messageService.retryStreamMessage(
		req.auth.userId,
		req.validatedData.params.messageId,
		callbacks,
		signal,
	),
);
