import { env } from "../../config/env.js";

export const createRefreshCookieOptions = (nodeEnv, maxAge, clientUrl) => {
	const secure = nodeEnv === "production" || clientUrl?.startsWith("https://") === true;
	return {
		httpOnly: true,
		path: "/",
		secure,
		sameSite: secure ? "none" : "lax",
		partitioned: secure,
		maxAge,
	};
};

export const refreshCookieOptions = createRefreshCookieOptions(
	env.NODE_ENV,
	env.REFRESH_TOKEN_MAX_AGE,
	env.CLIENT_URL,
);
