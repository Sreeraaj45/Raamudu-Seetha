import Peer from 'peerjs'
import { newGame, deal, guess, viewFor, MAX, ROUNDS } from './game.js'

const PREFIX = 'ramudu-seetha-v1-'
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), n => ALPHABET[n % 32]).join('')
export const normalizeCode = code => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
export const inviteLink = code => {
  const url = new URL(location.href)
  url.search = ''
  url.hash = ''
  url.searchParams.set('room', normalizeCode(code))
  return url.toString()
}
export const codeFromInput = raw => {
  const text = String(raw || '').trim()
  try {
    const room = new URL(text).searchParams.get('room')
    if (room) return normalizeCode(room)
  } catch {}
  return normalizeCode(text)
}
const secret = () => { let k = sessionStorage.getItem('key'); if (!k) sessionStorage.setItem('key', k = crypto.randomUUID()); return k }
const phase = g => g.phase === 'play' ? { ...g, round: g.round - 1 } : g // a redeal keeps the round number

function destroyPeer(peer) {
  try { peer?.destroy() } catch {}
}

export function host(name, onView, onError) {
  const conns = {}, ids = {}
  let g = { ...newGame(), players: [{ id: 'host', name, score: 0, online: true }] }
  let code = '', peer, closed = false, tries = 0

  const push = () => {
    if (closed || !peer?.open) return
    onView({ ...viewFor(g, 'host'), code, isHost: true })
    for (const [id, c] of Object.entries(conns)) {
      try { c.send({ view: { ...viewFor(g, id), code } }) } catch {}
    }
  }
  const setOnline = (id, online) => { g = { ...g, players: g.players.map(p => p.id === id ? { ...p, online } : p) } }

  const boot = () => {
    code = newCode()
    peer = new Peer(PREFIX + code)
    peer.on('open', push)
    peer.on('disconnected', () => { if (!closed) try { peer.reconnect() } catch {} })
    peer.on('error', e => {
      if (closed) return
      if (e.type === 'unavailable-id' && tries < 5) {
        tries++
        destroyPeer(peer)
        boot()
        return
      }
      closed = true
      destroyPeer(peer)
      onError(`Connection problem (${e.type}). Try again.`)
    })
    peer.on('connection', c => {
      c.on('data', m => {
        if (m?.type === 'join' && typeof m.key === 'string') {
          let id = ids[m.key]
          if (!g.players.some(p => p.id === id)) {
            if (g.phase !== 'lobby') return c.send({ error: 'This game has already started.' })
            if (g.players.length >= MAX) return c.send({ error: 'This room is full.' })
            id = ids[m.key] = crypto.randomUUID()
            g = { ...g, players: [...g.players, { id, name: String(m.name).slice(0, 16), score: 0, online: true }] }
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
  }
  boot()

  return {
    deal: () => { if (g.round >= ROUNDS && g.phase === 'result') g = { ...g, round: 0, players: g.players.map(p => ({ ...p, score: 0 })) }; g = deal(phase(g)); push() },
    guess: t => { g = guess(g, 'host', t); push() },
    leave: () => { closed = true; destroyPeer(peer) },
  }
}

export function join(code, name, onView, onError) {
  code = normalizeCode(code)
  let peer, c, closed = false, joined = false
  const timer = setTimeout(() => {
    if (joined || closed) return
    closed = true
    destroyPeer(peer)
    onError('Could not reach that room. Check the code and try again.')
  }, 10000)

  peer = new Peer()
  peer.on('open', () => {
    if (closed) return
    c = peer.connect(PREFIX + code, { reliable: true })
    c.on('open', () => c.send({ type: 'join', name, key: secret() }))
    c.on('data', m => {
      if (m?.error) return onError(m.error)
      joined = true
      clearTimeout(timer)
      onView(m.view)
    })
    c.on('close', () => { if (!closed && joined) onError('Lost the room. Go back and join again.') })
  })
  peer.on('error', e => {
    if (closed) return
    closed = true
    clearTimeout(timer)
    destroyPeer(peer)
    onError(e.type === 'peer-unavailable' ? 'No room with that code.' : `Connection problem (${e.type}). Try again.`)
  })

  return {
    guess: target => c?.send({ type: 'guess', target }),
    leave: () => { closed = true; clearTimeout(timer); try { c?.close() } catch {}; destroyPeer(peer) },
  }
}
