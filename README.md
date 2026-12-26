# Ramudu Seetha
Run: `npm install && npm run dev`. Test: `npm test`.
Deploy: push to GitHub, import the repo in Vercel (preset: Vite), Deploy.
No database: the host's browser holds the game, and players connect to it with WebRTC (PeerJS public broker).
Phones on mobile data usually need a TURN relay. The app fetches short-lived credentials from a public test relay, and you can override that with `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL` in Vercel.
