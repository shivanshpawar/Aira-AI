import axios from "axios";
import { MAX_FILE_BYTES } from "../../files/file.constants.js";

const downloadAsBuffer = async (url, signal) => {
	const response = await axios.get(url, {
		signal,
		timeout: 30000,
		maxContentLength: MAX_FILE_BYTES,
		responseType: "arraybuffer",
	});
	return Buffer.from(response.data);
};

export const downloadUtil = {
	downloadAsBuffer,
	downloadAsBase64: async (url, signal) => (await downloadAsBuffer(url, signal)).toString("base64"),
	downloadAsText: async (url, signal) => (await downloadAsBuffer(url, signal)).toString("utf8"),
};
