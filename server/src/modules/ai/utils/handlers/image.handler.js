import { downloadUtil } from "../download.util.js";

const buildParts = async (attachment, signal) => {
	const base64 = await downloadUtil.downloadAsBase64(attachment.url, signal);

	return [
		{
			inlineData: {
				mimeType: attachment.mimeType,
				data: base64,
			},
		},
	];
};

export const imageHandler = {
	buildParts,
};
