export const MIN = 3, MAX = 10, ROUNDS = 5
export const ROUND_CHOICES = [3, 5, 7, 10]
export const TIMER_CHOICES = [30, 60, 90, 120]
const POINTS = [1000, 0, 900, 800, 700, 600, 500, 400, 300, 100] // same order as cast.json
export const newGame = () => ({ phase: 'lobby', round: 0, rounds: ROUNDS, timer: 60, players: [], roles: {}, result: null, lastRamudu: null, lastSeetha: null })

const shuffle = (items, random) => {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]] }
  return next
}
const pick = (items, random) => items[Math.floor(random() * items.length)]

export function pickRamudu(players, lastRamudu, random = Math.random) {
  const eligible = players.filter(p => p.id !== lastRamudu)
  const pool = eligible.length ? eligible : players
  const fewest = Math.min(...pool.map(p => p.ramuduCount || 0))
  return pick(pool.filter(p => (p.ramuduCount || 0) === fewest), random).id
}
export function pickSeetha(players, ramuduId, lastSeetha, random = Math.random) {
  let eligible = players.filter(p => p.id !== ramuduId && p.id !== lastSeetha)
  if (!eligible.length) eligible = players.filter(p => p.id !== ramuduId)
  return pick(eligible, random).id
}

export function deal(g, random = Math.random) {
  if (g.players.length < MIN) return g
  const ramudu = pickRamudu(g.players, g.lastRamudu, random)
  const seetha = pickSeetha(g.players, ramudu, g.lastSeetha, random)
  const rest = shuffle(g.players.filter(p => p.id !== ramudu && p.id !== seetha).map(p => p.id), random)
  const roles = { [ramudu]: 0, [seetha]: 1 }
  rest.forEach((id, i) => { roles[id] = i + 2 })
  return {
    ...g, phase: 'play', round: g.round + 1, result: null, roles, lastRamudu: ramudu, lastSeetha: seetha,
    players: g.players.map(p => p.id === ramudu ? { ...p, ramuduCount: (p.ramuduCount || 0) + 1 } : p),
  }
}
export const holder = (g, role) => g.players.find(p => g.roles[p.id] === role)?.id

const scoreRound = (g, right, target, timeout = false) => {
  const gained = id => { const r = g.roles[id]; return r === 0 ? (right ? 1000 : 0) : r === 1 ? (right ? 0 : 1000) : POINTS[r] }
  return { ...g, phase: 'result', result: { right, target, timeout }, players: g.players.map(p => ({ ...p, gained: gained(p.id), score: p.score + gained(p.id) })) }
}

export function guess(g, by, target) {
  if (g.phase !== 'play' || by !== holder(g, 0) || by === target || !(target in g.roles)) return g
  return scoreRound(g, target === holder(g, 1), target)
}
export function timeout(g) {
  if (g.phase !== 'play') return g
  return scoreRound(g, false, null, true)
}
// What one player is allowed to see
export function viewFor(g, id) {
  const open = g.phase === 'result'
  return { phase: g.phase, round: g.round, rounds: g.rounds || ROUNDS, timer: g.timer || 60, me: id, result: g.result, myRole: g.roles[id], ramudu: holder(g, 0),
    players: g.players.map(p => ({ id: p.id, name: p.name, score: p.score, gained: open ? p.gained : null, role: open ? g.roles[p.id] : null, online: p.online })) }
}
