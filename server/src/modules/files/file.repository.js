import { File } from "./file.model.js";

const createFile = (data) => {
	return File.create(data);
};

const findFileById = (fileId) => {
	return File.findById(fileId);
};

const findFilesByIds = (fileIds) => {
	return File.find({
		_id: { $in: fileIds },
	});
};

const deleteFile = (fileId) => {
	return File.findByIdAndDelete(fileId);
};

export const fileRepository = {
	createFile,
	findFileById,
	findFilesByIds,
	deleteFile,
};
