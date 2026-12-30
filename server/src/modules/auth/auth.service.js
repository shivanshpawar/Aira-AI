import { authRepository } from "./auth.repository.js";
import { ApiError } from "../../shared/errors/ApiError.js";
import { HTTP_STATUS } from "../../shared/constants/httpStatus.js";
import {
	generateAccessToken,
	generateRefreshToken,
	verifyRefreshToken,
} from "../../shared/utils/jwt.js";
import { hashToken } from "../../shared/utils/crypto.js";
import { env } from "../../config/env.js";

const tokenPayload = (user) => ({ sub: user._id.toString(), role: user.role });

const createAuthResponse = async (user, context) => {
	const payload = tokenPayload(user);
	const refreshToken = generateRefreshToken(payload);
	const session = await authRepository.createSession({
		user: user._id,
		refreshToken: hashToken(refreshToken),
		userAgent: context.userAgent,
		ipAddress: context.ipAddress,
		expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_MAX_AGE),
	});

	return {
		user: user.toJSON(),
		accessToken: generateAccessToken({ ...payload, sid: session._id.toString() }),
		refreshToken,
	};
};

const register = async (userData, context) => {
	const existingUser = await authRepository.findUserByEmail(userData.email);

	if (existingUser) {
		throw new ApiError(HTTP_STATUS.CONFLICT, "User already exists");
	}

	const user = await authRepository.createUser(userData);

	return createAuthResponse(user, context);
};

const login = async (credentials, context) => {
	const { email, password } = credentials;

	const user = await authRepository.findUserByEmail(email, true);

	if (!user) {
		// Use the same response as a bad password so email addresses cannot be enumerated.
		throw new ApiError(HTTP_STATUS.UNAUTHORIZED, "Invalid email or password");
	}

	const isPasswordValid = await user.comparePassword(password);

	if (!isPasswordValid) {
		throw new ApiError(HTTP_STATUS.UNAUTHORIZED, "Invalid email or password");
	}

	return createAuthResponse(user, context);
};

const validateRefreshSession = async (refreshToken) => {
	if (!refreshToken) {
		throw new ApiError(HTTP_STATUS.UNAUTHORIZED, "Refresh token is missing");
	}

	const decoded = verifyRefreshToken(refreshToken);

	// Match the hash against a live session to support logout and server-side revocation.
	const hashedToken = hashToken(refreshToken);

	const session = await authRepository.findSessionByToken(hashedToken);

	if (!session || session.user.toString() !== decoded.sub) {
		throw new ApiError(HTTP_STATUS.UNAUTHORIZED, "Invalid session");
	}

	const user = await authRepository.findUserById(decoded.sub);

	if (!user) {
		throw new ApiError(HTTP_STATUS.UNAUTHORIZED, "User not found");
	}

	return {
		user,
		session,
		refreshTokenHash: hashedToken,
	};
};

const refresh = async (refreshToken) => {
	const { user, session, refreshTokenHash } =
		await validateRefreshSession(refreshToken);

	const payload = tokenPayload(user);
	const accessToken = generateAccessToken({ ...payload, sid: session._id.toString() });
	const nextRefreshToken = generateRefreshToken(payload);
	const nextTokenHash = hashToken(nextRefreshToken);
	const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_MAX_AGE);

	const rotatedSession = await authRepository.rotateSessionRefreshToken(
		session._id,
		refreshTokenHash,
		nextTokenHash,
		expiresAt,
	);

	if (!rotatedSession) {
		throw new ApiError(HTTP_STATUS.UNAUTHORIZED, "Invalid session");
	}

	return {
		accessToken,
		refreshToken: nextRefreshToken,
	};
};

const logout = async (refreshToken) => {
	// Expired and already-revoked cookies should still be cleared by the controller.
	if (refreshToken) await authRepository.revokeSessionByToken(hashToken(refreshToken));
};

export const authService = { register, login, refresh, logout };
