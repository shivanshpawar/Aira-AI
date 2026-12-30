import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import cookieParser from "cookie-parser";

import { env } from "./config/env.js";

import routes from "./routes/index.js";

import { globalRateLimiter } from "./middlewares/rateLimiter.middleware.js";
import { notFound } from "./middlewares/notFound.middleware.js";
import { errorHandler } from "./middlewares/error.middleware.js";

const app = express();

// Render forwards public requests through one trusted proxy. This restores the
// originating client IP for the global rate limiter and secure-cookie behavior.
if (env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.use(helmet());

app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

if (env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}

// Limit JSON payloads separately from multipart uploads to avoid unnecessary memory use.
app.use(express.json({ limit: "100kb" }));

app.use(cookieParser());

app.use(globalRateLimiter);

app.use("/api/v1", routes);

app.use(notFound);

app.use(errorHandler);

export default app;
