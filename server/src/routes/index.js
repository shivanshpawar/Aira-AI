import { Router } from "express";
import authRoutes from "../modules/auth/auth.routes.js";
import chatRoutes from "../modules/chat/chat.routes.js";
import fileRoutes from "../modules/files/file.routes.js";
import healthRoutes from "../modules/health/health.routes.js";
import messageRoutes from "../modules/messages/message.routes.js";
import userRoutes from "../modules/users/user.routes.js";

const router = Router();

router.use("/health", healthRoutes);
router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/chats", chatRoutes);
router.use("/messages", messageRoutes);
router.use("/files", fileRoutes);

export default router;
