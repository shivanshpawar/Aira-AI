import { User } from "./user.model.js";
import { Session } from "../auth/session.model.js";

const findUserById = async (userId) => {
	return User.findById(userId);
};

const findUserByIdWithPassword = async (userId) => {
	return User.findById(userId).select("+password");
};

const updateProfile = async (userId, updates) => {
	return User.findByIdAndUpdate(
		userId,
		{ $set: updates },
		{ returnDocument: "after", runValidators: true },
	);
};

const revokeOtherSessions = async (userId, sessionId) => {
	return Session.updateMany(
		{ user: userId, isRevoked: false, _id: { $ne: sessionId } },
		{ isRevoked: true },
	);
};

export const userRepository = {
	findUserById,
	findUserByIdWithPassword,
	updateProfile,
	revokeOtherSessions,
}
