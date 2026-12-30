import { User } from "../users/user.model.js";
import { Session } from "./session.model.js";

export const authRepository = {
	async createUser(userData) {
		return User.create(userData);
	},

	async findUserByEmail(email, includePassword = false) {
		const query = User.findOne({ email });

		if (includePassword) {
			query.select("+password");
		}

		return query;
	},

	async findUserById(userId) {
		return User.findById(userId);
	},

	async createSession(sessionData) {
		return Session.create(sessionData);
	},

	async findSessionByToken(hashedToken) {
		// Expired sessions are treated as invalid even if TTL cleanup has not run yet.
		return Session.findOne({
			refreshToken: hashedToken,
			isRevoked: false,
			expiresAt: { $gt: new Date() },
		});
	},

	async rotateSessionRefreshToken(
		sessionId,
		currentTokenHash,
		nextTokenHash,
		expiresAt,
	) {
		// Compare-and-replace makes each refresh token usable only once, including across instances.
		return Session.findOneAndUpdate(
			{
				_id: sessionId,
				refreshToken: currentTokenHash,
				isRevoked: false,
				expiresAt: { $gt: new Date() },
			},
			{
				$set: {
					refreshToken: nextTokenHash,
					expiresAt,
				},
			},
			{ returnDocument: "after" },
		);
	},

	async findSessionUser(sessionId, userId) {
		const session = await Session.findOne({
			_id: sessionId,
			user: userId,
			isRevoked: false,
			expiresAt: { $gt: new Date() },
		}).select("user").populate("user", "role").lean();
		return session?.user;
	},

	async revokeSessionByToken(refreshToken) {
		await Session.updateOne({ refreshToken }, { $set: { isRevoked: true } });
	},
};
