import { supabase } from './supabase.js'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const normalizeCode = code => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
export const inviteLink = code => {
  const url = new URL(location.href)
  url.search = ''
  url.hash = ''
  if ((url.hostname === 'localhost' || url.hostname === '127.0.0.1') && typeof __LAN_HOST__ === 'string' && __LAN_HOST__) {
    url.hostname = __LAN_HOST__
  }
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
const storeGet = key => { try { return localStorage.getItem(key) } catch { return '' } }
const storeSet = (key, value) => { try { localStorage.setItem(key, value) } catch {} }
const storeDel = key => { try { localStorage.removeItem(key) } catch {} }
const uuid = () => {
  try { if (crypto.randomUUID) return crypto.randomUUID() } catch {}
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
}
export const savedSeat = () => ({ name: storeGet('rs-name'), code: storeGet('rs-room'), secret: storeGet('rs-secret') })
export const rememberName = name => storeSet('rs-name', name)
const secret = () => { let k = storeGet('rs-secret'); if (!k) storeSet('rs-secret', k = uuid()); return k }
const rememberRoom = code => storeSet('rs-room', normalizeCode(code))
export const forgetRoom = () => { storeDel('rs-room') }

const failText = error => error?.message?.replace(/^.*?:\s*/, '') || 'Could not reach the room. Try again.'

async function rpc(name, args) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(failText(error))
  return data
}

function connect(code, name, onView, onError) {
  let closed = false, channel, poll, view
  const refresh = async () => {
    if (closed) return
    try {
      view = await rpc('room_view', { p_code: code, p_secret: secret() })
      onView(view)
    } catch (e) {
      if (!closed) onError(e.message)
    }
  }
  const start = async () => {
    rememberRoom(code)
    rememberName(name)
    await refresh()
    if (closed || !supabase) return
    channel = supabase.channel('room-' + code)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: 'code=eq.' + code }, refresh)
      .subscribe()
    poll = setInterval(refresh, 2000)
  }
  const onShow = () => { if (document.visibilityState === 'visible') refresh() }
  document.addEventListener('visibilitychange', onShow)
  window.addEventListener('pageshow', onShow)
  start()
  const act = async (fn, args) => {
    try { view = await rpc(fn, args); onView(view); return true }
    catch (e) { onError(e.message); return false }
  }
  const seat = () => ({ p_code: code, p_secret: secret() })
  return {
    deal: () => act('deal_round', seat()),
    guess: target => act('submit_guess', { ...seat(), p_target: target }),
    expire: () => act('expire_round', seat()),
    pulse: () => act('room_view', seat()),
    setRounds: rounds => act('set_rounds', { ...seat(), p_rounds: rounds }),
    setTimer: seconds => act('set_timer', { ...seat(), p_seconds: seconds }),
    setGame: game => act('set_game', { ...seat(), p_game: game }),
    showReady: () => act('show_ready', seat()),
    showSetup: (category, names) => act('show_setup', { ...seat(), p_category: category, p_names: names }),
    showStart: () => act('show_start', seat()),
    showPick: index => act('show_pick', { ...seat(), p_index: index }),
    showCall: () => act('show_call', seat()),
    showReact: () => act('show_react', seat()),
    showNext: () => act('show_next', seat()),
    showRestart: () => act('show_restart', seat()),
    leave: () => {
      closed = true
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onShow)
      window.removeEventListener('pageshow', onShow)
      try { channel?.unsubscribe() } catch {}
      rpc('leave_room', seat()).catch(() => {})
    },
  }
}

export function host(name, game, onView, onError) {
  let room
  const boot = async () => {
    try {
      const created = await rpc('create_room', { p_name: name, p_secret: secret() })
      let view = await rpc('set_game', { p_code: created.code, p_secret: secret(), p_game: game })
      if (game === 'show' && view.showCategory !== 'Animals') {
        view = await rpc('show_setup', { p_code: created.code, p_secret: secret(), p_category: 'Animals', p_names: null })
      }
      room = connect(view.code, name, onView, onError)
      onView(view)
    } catch (e) { onError(e.message) }
  }
  boot()
  return wrap(() => room)
}

function wrap(get) {
  return {
    deal: () => get()?.deal(),
    guess: t => get()?.guess(t),
    expire: () => get()?.expire(),
    pulse: () => get()?.pulse(),
    setRounds: n => get()?.setRounds(n),
    setTimer: n => get()?.setTimer(n),
    setGame: g => get()?.setGame(g),
    showReady: () => get()?.showReady(),
    showSetup: (c, n) => get()?.showSetup(c, n),
    showStart: () => get()?.showStart(),
    showPick: i => get()?.showPick(i),
    showCall: () => get()?.showCall(),
    showReact: () => get()?.showReact(),
    showNext: () => get()?.showNext(),
    showRestart: () => get()?.showRestart(),
    leave: () => get()?.leave(),
  }
}

export function join(code, name, onView, onError) {
  code = normalizeCode(code)
  let room
  const boot = async () => {
    try {
      const view = await rpc('join_room', { p_code: code, p_name: name, p_secret: secret() })
      room = connect(code, name, onView, onError)
      onView(view)
    } catch (e) { onError(e.message) }
  }
  boot()
  return wrap(() => room)
}

export function rejoin(onView, onError) {
  const seat = savedSeat()
  if (!seat.code || !seat.secret || !seat.name) {
    onError('No saved seat to rejoin.')
    return { leave() {} }
  }
  return join(seat.code, seat.name, onView, onError)
}
