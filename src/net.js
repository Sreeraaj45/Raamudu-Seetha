import Peer from 'peerjs'
import { newGame, deal, guess, viewFor, MAX, ROUNDS } from './game.js'
const PREFIX = 'ramudu-seetha-v1-'
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), n => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32]).join('')
const secret = () => { let k = sessionStorage.getItem('key'); if (!k) sessionStorage.setItem('key', k = crypto.randomUUID()); return k }

const phase = g => g.phase === 'play' ? { ...g, round: g.round - 1 } : g // a redeal keeps the round number
export function host(name, onView, onError) {
  const code = newCode(), conns = {}, ids = {}
  let g = { ...newGame(), players: [{ id: 'host', name, score: 0, online: true }] }
  const peer = new Peer(PREFIX + code)
  const push = () => {
    onView({ ...viewFor(g, 'host'), code, isHost: true })
    for (const [id, c] of Object.entries(conns)) c.send({ view: { ...viewFor(g, id), code } })
  }
  const setOnline = (id, online) => { g = { ...g, players: g.players.map(p => p.id === id ? { ...p, online } : p) } }
  peer.on('open', push)
  peer.on('error', e => onError(`Connection problem (${e.type}). Reload and try again.`))
  peer.on('disconnected', () => peer.reconnect())
  peer.on('connection', c => {
    c.on('data', m => {
      if (m?.type === 'join' && typeof m.key === 'string') {
        let id = ids[m.key]
        if (!g.players.some(p => p.id === id)) {
          if (g.phase !== 'lobby') return c.send({ error: 'This game has already started.' })
          if (g.players.length >= MAX) return c.send({ error: 'This room is full.' })
          id = ids[m.key] = crypto.randomUUID()
          g = { ...g, players: [...g.players, { id, name: String(m.name).slice(0, 16), score: 0 }] }
        }
        conns[id] = c; c.id_ = id; setOnline(id, true); push()
      }
      if (m?.type === 'guess' && c.id_) { g = guess(g, c.id_, m.target); push() }
    })
    c.on('close', () => {
      const id = c.id_
      if (!id || conns[id] !== c) return
      delete conns[id]
      if (g.phase === 'lobby') g = { ...g, players: g.players.filter(p => p.id !== id) }
      else setOnline(id, false)
      push()
    })
  })
  return {
    deal: () => { if (g.round >= ROUNDS && g.phase === 'result') g = { ...g, round: 0, players: g.players.map(p => ({ ...p, score: 0 })) }; g = deal(phase(g)); push() },
    guess: t => { g = guess(g, 'host', t); push() },
  }
}

export function join(code, name, onView, onError) {
  const peer = new Peer()
  let c
  peer.on('open', () => {
    c = peer.connect(PREFIX + code, { reliable: true })
    c.on('open', () => c.send({ type: 'join', name, key: secret() }))
    c.on('data', m => m.error ? onError(m.error) : onView(m.view))
    c.on('close', () => onError('Lost the room. Reload and join again.'))
  })
  peer.on('error', e => onError(e.type === 'peer-unavailable' ? 'No room with that code.' : `Connection problem (${e.type}). Reload and try again.`))
  return { guess: target => c.send({ type: 'guess', target }) }
}
