import mongoose from "mongoose";
import { ApiResponse } from "../../shared/responses/ApiResponse.js";
import { HTTP_STATUS } from "../../shared/constants/httpStatus.js";

export const getHealth = (req, res) => {
	if (mongoose.connection.readyState !== 1) {
		return ApiResponse.error(res, HTTP_STATUS.SERVICE_UNAVAILABLE, "Database is unavailable.");
	}

	return ApiResponse.success(
		res,
		HTTP_STATUS.OK,
		"Server is up and running",
		{
			status: "healthy",
			version: "1.0.0",
			timestamp: new Date().toISOString(),
		}
	);
};
