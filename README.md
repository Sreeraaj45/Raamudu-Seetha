# Ramudu Seetha
Create a room, then choose Ramudu Seetha or SHOW.
Run: `npm install && npm run dev`. Test: `npm test`.
Apply the SQL in `supabase/migrations` in the Supabase SQL editor, including `20261226210000_game_choice_and_show.sql`.
Copy the Supabase URL and publishable key into `.env.local` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
Phones on the same Wi-Fi should open the Network URL from `npm run dev`, not `localhost`.
Deploy: push to GitHub, import the repo in Vercel (preset: Vite), set the same `VITE_` vars, Deploy. `.env.production` already carries the public project URL and publishable key for the build.
Rooms live in Supabase. The host browser is no longer the server, so a phone can turn its screen off and rejoin with the room code.
