# Ramudu Seetha
Run: `npm install && npm run dev`. Test: `npm test`.
Deploy: push to GitHub, import the repo in Vercel (preset: Vite), Deploy.
No database: the host's browser holds the game, and players connect to it with WebRTC (PeerJS public broker).
Phones on different networks may need a TURN relay. Set `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL` in Vercel if joins fail across mobile data.
