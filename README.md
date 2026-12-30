# Aira AI

A full-stack conversational AI application built with the MERN stack. I built Aira so I could switch between Gemini and Groq without starting a new conversation. It streams responses in real time, keeps chat history, and summarizes long conversations to manage context.

## Features

- **Multiple AI providers:** Switch between Gemini and Groq within the same chat. The selected provider and model are saved with the conversation.
- **Real-time responses:** Stream replies as they arrive, stop generation, retry the latest failed or cancelled response, or regenerate the latest completed reply.
- **Conversation history:** Create, rename, search, pin, archive and delete chats. Each chat keeps an in-memory draft for the current tab, including text entered while a reply is streaming.
- **Context management:** Keep recent messages within a provider-specific text budget and use a saved conversation summary when available.
- **File attachments:** Send images, PDFs, Markdown and text files to Gemini when uploads are configured.
- **Chat interface:** Responsive workspace, Markdown and table rendering, syntax-highlighted code with copy controls, and account settings.

> Editing a user message replaces the conversation after that message. It does not create a separate conversation branch.

## Tech Stack

| Layer | Technologies |
| --- | --- |
| Frontend | ![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white) ![Redux Toolkit](https://img.shields.io/badge/Redux%20Toolkit-764ABC?style=flat-square&logo=redux&logoColor=white) ![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white) |
| Backend | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![Express](https://img.shields.io/badge/Express-343434?style=flat-square&logo=express&logoColor=white) ![Zod](https://img.shields.io/badge/Zod-3E67B1?style=flat-square&logo=zod&logoColor=white) |
| Database | ![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=flat-square&logo=mongodb&logoColor=white) ![Mongoose](https://img.shields.io/badge/Mongoose-880000?style=flat-square&logo=mongoose&logoColor=white) |
| AI & storage | ![Google Gemini](https://img.shields.io/badge/Gemini-3B82F6?style=flat-square&logo=googlegemini&logoColor=white) ![Groq](https://img.shields.io/badge/Groq-F55036?style=flat-square) ![ImageKit](https://img.shields.io/badge/ImageKit-1769FF?style=flat-square) |
| Language & tooling | ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black) ![ESLint](https://img.shields.io/badge/ESLint-4B32C3?style=flat-square&logo=eslint&logoColor=white) ![npm](https://img.shields.io/badge/npm-CB3837?style=flat-square&logo=npm&logoColor=white) |

React 19, React Router 7, Tailwind CSS 4 and RTK Query power the client. The API uses Express 5, Mongoose, JWT, bcrypt, Multer and Zod. AI integrations use `@google/genai` and `groq-sdk`; PDF text extraction uses `pdf-parse`.

## Architecture

Aira runs as two separate applications: a React client and a modular Express API. MongoDB stores application data, and the API is the only layer that calls AI providers or accesses storage credentials.

```mermaid
flowchart TD
    UI["React client<br/>RTK Query + Fetch"]
    API["Express API · /api/v1<br/>Auth · Validation · Rate limiting"]
    AUTH["Auth and account modules"]
    CHAT["Chat and message services"]
    CONTEXT["Context window + summary"]
    PROVIDER["AI service · Provider factory"]
    GEMINI["Gemini"]
    GROQ["Groq"]
    FILES["File module"]
    DB[("MongoDB")]
    STORAGE["ImageKit"]

    UI -->|"REST · multipart · chat prompts"| API
    API -->|"JSON · SSE"| UI
    API --> AUTH
    API --> CHAT
    API --> FILES
    AUTH --> DB
    CHAT <-->|"Chats · messages · usage"| DB
    FILES -->|"Metadata"| DB
    FILES -->|"Uploaded content"| STORAGE
    CHAT --> CONTEXT
    CONTEXT --> PROVIDER
    PROVIDER --> GEMINI
    PROVIDER --> GROQ
    FILES -.->|"Owned attachment references"| CHAT
    STORAGE -.->|"File contents for Gemini request"| PROVIDER
```

### Response streaming

I used Server-Sent Events (SSE) because the response flows from the server to the browser after a prompt is submitted. The client uses `fetch()` instead of a native `EventSource` connection so it can send a POST body and an access token.

1. The [message service](server/src/modules/messages/message.service.js) verifies chat access and attachment ownership, saves the user prompt, and creates an assistant message with a generating status.
2. The [AI service](server/src/modules/ai/ai.service.js) selects the provider through a shared factory and normalizes generation events.
3. The [message controller](server/src/modules/messages/message.controller.js) sends SSE frames of type `chunk`, `done` or `error`. Heartbeats keep the connection active while the model is responding.
4. The [stream client](client/src/services/streaming/chatStream.js) parses incoming frames. [useChatStream](client/src/features/messages/hooks/useChatStream.js) updates the visible reply and refetches the persisted history when the request ends.

Stopping a stream aborts the request. The partial response is saved with a cancelled status; failed or cancelled responses are excluded from future model context. A stream that ends without a `done` event is treated as incomplete.

### Providers and conversation context

The [model catalog](server/src/modules/ai/model-catalog.js) compares the app’s model allow-list with the provider’s available models, caches discovery for 60 seconds, and hides providers that reject their credentials. New chats prefer Groq when it is available. If a model is retired, the server can migrate an older chat to its provider's current default.

| Provider | Models configured in this repository | Attachments |
| --- | --- | --- |
| Groq | `openai/gpt-oss-20b`, `openai/gpt-oss-120b` | No |
| Gemini | `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemini-2.5-flash` | Yes, with ImageKit configured |

Model availability depends on your API key. See [AI constants](server/src/modules/ai/ai.constants.js) for the supported IDs and default models.

The [context builder](server/src/modules/ai/utils/context-window.js) estimates text tokens, selects recent completed messages, and reserves space for a saved summary. Provider-reported usage is recorded separately. The [summary service](server/src/modules/ai/services/summary.service.js) runs in the background after cumulative usage reaches the configured threshold, and later refreshes the summary as usage grows. Editing or deleting a message invalidates the old summary.

### Persistence and message consistency

| Model | Stores |
| --- | --- |
| [User](server/src/modules/users/user.model.js) | Account, password hash and profile |
| [Session](server/src/modules/auth/session.model.js) | Hashed refresh token and session expiry |
| [Chat](server/src/modules/chat/chat.model.js) | Owner, title, selected model, message statistics, token usage and summary |
| [Message](server/src/modules/messages/message.model.js) | Prompt or reply, status, attachments, provider/model and usage |
| [File](server/src/modules/files/file.model.js) | Owner, file metadata and ImageKit reference |

A chat-level operation lock stored in MongoDB prevents competing sends, edits and retries from changing the same conversation at once. The lock uses an expiring lease so an abandoned operation can be recovered. Summary writes check the source history version so an older background task cannot restore a summary invalidated by an edit.

### Authentication and uploads

- Short-lived access tokens are held in client memory; refresh tokens are stored in HTTP-only cookies and rotated against server-side sessions.
- Passwords are hashed with bcrypt. Revoked sessions also invalidate subsequent protected requests.
- Chat and file ownership checks run on the server. Zod validates request bodies, and Helmet, restricted CORS and rate limiting are applied at the API layer.
- Uploaded file metadata is kept in MongoDB, while ImageKit stores the file contents. The server validates file types and known file signatures before upload.
- Each upload accepts one file up to **10 MiB**, and a Gemini message can reference up to **10 unique attachments**. PDFs are processed as extracted text, not OCR.

## Project Structure

```text
aira-ai/
├── client/
│   ├── public/                 # Logo and favicon
│   ├── src/
│   │   ├── app/                 # Routing
│   │   ├── components/          # Shared UI
│   │   ├── features/            # Auth, chats, messages, files, health
│   │   ├── layouts/             # Auth and chat workspace
│   │   ├── routes/              # Route and session guards
│   │   ├── services/
│   │   │   ├── api/             # RTK Query and token refresh
│   │   │   └── streaming/       # SSE request and frame parsing
│   │   └── store/               # Redux store
│   ├── test/
│   ├── .env.example
│   └── package.json
├── server/
│   ├── src/
│   │   ├── config/              # Environment, MongoDB, ImageKit
│   │   ├── middlewares/
│   │   ├── modules/
│   │   │   ├── ai/              # Providers, adapters, context and summaries
│   │   │   ├── auth/
│   │   │   ├── chat/
│   │   │   ├── messages/
│   │   │   ├── files/
│   │   │   ├── users/
│   │   │   └── health/
│   │   ├── routes/
│   │   ├── services/storage/
│   │   ├── shared/
│   │   ├── app.js
│   │   └── server.js
│   ├── test/
│   ├── .env.example
│   └── package.json
├── LICENSE
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 24 and npm
- MongoDB (local instance or a hosted database)
- A Gemini or Groq API key
- ImageKit credentials only if you want to enable file uploads and profile avatars

### 1. Clone the repository

```bash
git clone https://github.com/ShivanshPawar/aira-ai.git
cd aira-ai
```

### 2. Start the server

```bash
cd server
npm ci
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp` if preferred.

Edit `server/.env` using [server/.env.example](server/.env.example) as the template. Set your database URI, at least one AI key, and separate JWT secrets. Generate a random secret twice using this command:

```bash
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

```bash
npm run dev
```

### 3. Start the client

Open another terminal from the repository root.

```bash
cd client
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The API is available at [http://localhost:5000/api/v1/health](http://localhost:5000/api/v1/health).

Vite proxies local API calls. If Vite chooses another port, update `CLIENT_URL` to the exact browser origin and restart the server.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Database connection; example uses `mongodb://127.0.0.1:27017/aira`. |
| `CLIENT_URL` | Allowed frontend origin; local default example: `http://localhost:5173`. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Two distinct signing secrets. |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | At least one required; set both to switch providers. |
| `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT` | Set all three for uploads, or leave all blank for text-only chat. |
| `NODE_ENV`, `PORT` | Default to `development` and `5000`. |
| `ACCESS_TOKEN_EXPIRES`, `REFRESH_TOKEN_EXPIRES` | Default to `15m` and `7d`. |

The optional client variable `VITE_API_BASE_URL` is documented in [client/.env.example](client/.env.example). Do not put provider keys or JWT secrets in the client environment.

### Deployment

For a production build, run `npm run build` in `client/` and serve the resulting `dist/` directory with SPA routing. Run `npm start` in `server/` with `NODE_ENV=production`. Set `CLIENT_URL` to the deployed frontend's origin, and rebuild the client with the HTTPS API URL. If cross-site cookies are blocked, proxy `/api/v1` through the frontend host and rebuild with `VITE_API_BASE_URL=/api/v1`.

## API Reference

All routes are relative to `/api/v1`. Protected routes require a bearer access token. Refresh and logout use the HTTP-only refresh cookie.

| Area | Method and route |
| --- | --- |
| [Health](server/src/modules/health/health.routes.js) | `GET /health` |
| [Auth](server/src/modules/auth/auth.routes.js) | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` |
| [Account](server/src/modules/users/user.routes.js) | `GET /users/me`, `PATCH /users/me`, `PATCH /users/me/password` |
| [Chats](server/src/modules/chat/chat.routes.js) | `GET /chats`, `POST /chats`, `GET /chats/archived`, `GET /chats/models` |
| Chat management | `GET`, `PATCH`, `DELETE /chats/:chatId`; `PATCH /chats/:chatId/rename`, `PATCH /chats/:chatId/pin`, `PATCH /chats/:chatId/archive` |
| [Messages](server/src/modules/messages/message.routes.js) | `GET /messages/:chatId`, `POST /messages`, `POST /messages/stream`, `PUT` or `DELETE /messages/:messageId` |
| Reply actions | `POST /messages/:messageId/retry/stream`, `POST /messages/:messageId/regenerate` |
| [Files](server/src/modules/files/file.routes.js) | `POST /files/upload` (multipart field: `file`) |

Ordinary API responses use a JSON envelope. A streaming request returns a JSON error if it is rejected before the stream opens; after acceptance, it uses SSE.

## Testing

Run the following from the repository root:

```bash
npm --prefix server run lint
npm --prefix server test
npm --prefix client run lint
npm --prefix client test
npm --prefix client run build
```

The tests cover model discovery, session rotation, chat mutation locks, attachment validation, incomplete streams and mobile workspace behaviour. To include the HTTP integration test, set `TEST_MONGOD` to the path of a local `mongod` executable. The test starts a temporary database and uses mocked provider responses rather than calling live AI APIs.

## Author

Shivansh Pawar

## License

[MIT](LICENSE) © 2026 [Shivansh Pawar](https://www.linkedin.com/in/shivansh-pawar-853355322/).
