import { imagekitProvider } from "./providers/imagekit.provider.js";

const providers = {
	IMAGEKIT: imagekitProvider,
};

const getProvider = (provider = "IMAGEKIT") => {

	// Centralizing lookup keeps upload and deletion on the same configured storage backend.
	const storageProvider = providers[provider];

	if (!storageProvider) {
		throw new Error(`Unknown storage provider: ${provider}`);
	}

	return storageProvider;
};

const upload = async (
	file,
	provider = "IMAGEKIT"
) => {

	return getProvider(provider).upload(file);
};

const remove = async (
	fileId,
	provider = "IMAGEKIT"
) => {

	return getProvider(provider).delete(fileId);
};

export const storageService = {
	upload,
	remove,
};
