import mongoose from "mongoose";
import { env } from "./env.js";

export const connectDB = async () => {
	try {
		await mongoose.connect(env.MONGODB_URI);
		console.log("Connected to MongoDB");
	} catch (error) {
		// Driver messages can contain the connection string.
		throw new Error(`MongoDB connection failed (${error.name}). Check MONGODB_URI and database access.`);
	}
};
