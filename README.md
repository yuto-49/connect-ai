# ConnectAI

ConnectAI is a LinkedIn-like professional social platform with:
- Post feed (text + image), likes, comments, infinite scroll
- Real-time direct messaging (Socket.io)
- AI Chat tab with Anthropic streaming responses (SSE)
- Notifications for likes, comments, and DMs
- Node Map graph navigation overlay

## Local setup

```bash
# 1. Clone and install
git clone ...
cd connectai
npm install          # installs root concurrently
cd server && npm install
cd ../client && npm install

# 2. Environment
cp .env.example .env
# Fill in: DATABASE_URL, REDIS_URL, JWT_SECRET, ANTHROPIC_API_KEY

# 3. Start database
docker-compose up -d

# 4. Run migrations + seed
cd server
npx prisma migrate dev
npx prisma db seed

# 5. Run the app
cd ..
npm run dev          # starts both client (port 5173) and server (port 3001)
```

## URLs
- Client: http://localhost:5173
- Server: http://localhost:3001
- Uploads: http://localhost:3001/uploads

## Notes
- Google OAuth is optional in local development.
- AI Chat uses Anthropic by default (`claude-sonnet-4-20250514`).
