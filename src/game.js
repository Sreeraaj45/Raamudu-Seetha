export const MIN = 3, MAX = 10, ROUNDS = 5
const POINTS = [1000, 0, 900, 800, 700, 600, 500, 400, 300, 100] // same order as cast.json
export const newGame = () => ({ phase: 'lobby', round: 0, players: [], roles: {}, result: null })

export function deal(g, random = Math.random) {
  if (g.players.length < MIN) return g
  const deck = g.players.map((_, i) => i)
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
  return { ...g, phase: 'play', round: g.round + 1, result: null, roles: Object.fromEntries(g.players.map((p, i) => [p.id, deck[i]])) }
}
export const holder = (g, role) => g.players.find(p => g.roles[p.id] === role)?.id

export function guess(g, by, target) {
  if (g.phase !== 'play' || by !== holder(g, 0) || by === target || !(target in g.roles)) return g
  const right = target === holder(g, 1)
  const gained = id => { const r = g.roles[id]; return r === 0 ? (right ? 1000 : 0) : r === 1 ? (right ? 0 : 1000) : POINTS[r] }
  return { ...g, phase: 'result', result: { right, target }, players: g.players.map(p => ({ ...p, gained: gained(p.id), score: p.score + gained(p.id) })) }
}
// What one player is allowed to see
export function viewFor(g, id) {
  const open = g.phase === 'result'
  return { phase: g.phase, round: g.round, me: id, result: g.result, myRole: g.roles[id], ramudu: holder(g, 0),
    players: g.players.map(p => ({ id: p.id, name: p.name, score: p.score, gained: open ? p.gained : null, role: open ? g.roles[p.id] : null, online: p.online })) }
}
