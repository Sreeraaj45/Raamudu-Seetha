# Ramudu Seetha
Run: `npm install && npm run dev`. Test: `npm test`.
Copy the Supabase URL and publishable key into `.env.local` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
Deploy: push to GitHub, import the repo in Vercel (preset: Vite), set the same `VITE_` vars, Deploy.
Rooms live in Supabase. The host browser is no longer the server, so a phone can turn its screen off and rejoin with the room code.
