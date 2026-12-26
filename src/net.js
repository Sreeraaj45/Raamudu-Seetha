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
const storeGet = key => { try { return sessionStorage.getItem(key) } catch { return null } }
const storeSet = (key, value) => { try { sessionStorage.setItem(key, value) } catch {} }
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
const secret = () => { let k = storeGet('key'); if (!k) storeSet('key', k = uuid()); return k }
const phase = g => g.phase === 'play' ? { ...g, round: g.round - 1 } : g // a redeal keeps the round number
const CONNECT = { reliable: true, serialization: 'json' }

const STUN = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
]
let turnCache = null

function envTurn() {
  const urls = String(import.meta.env.VITE_TURN_URL || '').split(',').map(s => s.trim()).filter(Boolean)
  const username = import.meta.env.VITE_TURN_USERNAME
  const credential = import.meta.env.VITE_TURN_CREDENTIAL
  return urls.length && username && credential ? { urls, username, credential } : null
}

async function fetchTurn() {
  const fromEnv = envTurn()
  if (fromEnv) return fromEnv
  if (turnCache && Date.now() < turnCache.exp) return turnCache.server
  const ac = new AbortController()
  const wait = setTimeout(() => ac.abort(), 4000)
  try {
    const cred = await fetch('https://turn.elixir-webrtc.org/?service=turn&username=ramudu', { method: 'POST', signal: ac.signal }).then(r => r.ok ? r.json() : null)
    const urls = cred?.uris || cred?.urls
    if (!urls || !cred.username || !(cred.password || cred.credential)) return null
    const server = { urls, username: cred.username, credential: cred.password || cred.credential }
    turnCache = { server, exp: Date.now() + Math.max(60, Number(cred.ttl) || 600) * 1000 - 60000 }
    return server
  } catch {
    return null
  } finally {
    clearTimeout(wait)
  }
}

async function peerOpts() {
  const iceServers = [...STUN]
  const turn = await fetchTurn()
  if (turn) iceServers.push(turn)
  return { debug: 0, config: { iceServers, sdpSemantics: 'unified-plan' } }
}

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

  const boot = async () => {
    code = newCode()
    const opts = await peerOpts()
    if (closed) return
    peer = new Peer(PREFIX + code, opts)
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
            id = ids[m.key] = uuid()
            g = { ...g, players: [...g.players, { id, name: String(m.name).slice(0, 16), score: 0, online: true }] }
          }
          conns[id] = c; c.id_ = id; setOnline(id, true); push()
        }
        if (m?.type === 'guess' && c.id_) { g = guess(g, c.id_, m.target); push() }
      })
      c.on('error', () => {})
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
  let peer, c, closed = false, joined = false, attempts = 0, wait
  const fail = message => {
    if (closed) return
    closed = true
    clearTimeout(timer)
    clearTimeout(wait)
    destroyPeer(peer)
    onError(message)
  }
  const timer = setTimeout(() => {
    if (joined || closed) return
    fail('Could not connect to that room. Keep the host page open and try again.')
  }, 22000)

  const connect = () => {
    if (closed || joined) return
    attempts++
    try { c?.close() } catch {}
    c = peer.connect(PREFIX + code, CONNECT)
    const mine = c
    wait = setTimeout(() => {
      if (closed || joined || mine !== c || mine.open) return
      if (attempts < 3) return connect()
      fail('Could not connect to that room. Keep the host page open and try again.')
    }, 7000)
    mine.on('open', () => {
      if (closed || mine !== c) return
      clearTimeout(wait)
      mine.send({ type: 'join', name, key: secret() })
    })
    mine.on('data', m => {
      if (m?.error) return fail(m.error)
      joined = true
      closed = false
      clearTimeout(timer)
      clearTimeout(wait)
      onView(m.view)
    })
    mine.on('error', () => { if (!joined && attempts < 3) connect() })
    mine.on('close', () => { if (!closed && joined) onError('Lost the room. Go back and join again.') })
  }

  const start = async () => {
    const opts = await peerOpts()
    if (closed) return
    peer = new Peer(opts)
    peer.on('open', () => { if (!closed) connect() })
    peer.on('disconnected', () => { if (!closed) try { peer.reconnect() } catch {} })
    peer.on('error', e => {
      if (closed) return
      fail(e.type === 'peer-unavailable' ? 'No room with that code. Check the host page is still open.' : `Connection problem (${e.type}). Try again.`)
    })
  }
  start()

  return {
    guess: target => c?.send({ type: 'guess', target }),
    leave: () => { closed = true; clearTimeout(timer); clearTimeout(wait); try { c?.close() } catch {}; destroyPeer(peer) },
  }
}
