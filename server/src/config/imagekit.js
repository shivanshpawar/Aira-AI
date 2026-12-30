import ImageKit from "imagekit";
import { env } from "./env.js";

export const uploadsEnabled = Boolean(
	env.IMAGEKIT_PUBLIC_KEY && env.IMAGEKIT_PRIVATE_KEY && env.IMAGEKIT_URL_ENDPOINT,
);

let client;

export const getImageKit = () => {
	if (!uploadsEnabled) throw new Error("ImageKit is not configured.");
	client ??= new ImageKit({
		publicKey: env.IMAGEKIT_PUBLIC_KEY,
		privateKey: env.IMAGEKIT_PRIVATE_KEY,
		urlEndpoint: env.IMAGEKIT_URL_ENDPOINT,
	});
	return client;
};
