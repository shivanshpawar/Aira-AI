import multer from "multer";
import { MAX_FILE_BYTES } from "../modules/files/file.constants.js";

const storage = multer.memoryStorage();

const upload = multer({
	// Keep the file in memory because it is validated and forwarded to storage immediately.
	storage,

	limits: {
		fileSize: MAX_FILE_BYTES,
		files: 1,
		fields: 0,
	},
});

export const uploadSingleFile = (req, res, next) => {
	// Accept any field name so browser and Postman clients are not coupled to one key,
	// while the multer limit still guarantees exactly one uploaded file.
	upload.any()(req, res, (error) => {
		if (error) {
			return next(error);
		}

		req.file = req.files?.[0];

		return next();
	});
};
