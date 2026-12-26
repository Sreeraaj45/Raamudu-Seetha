import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import cast from './cast.json'
import { host, join, inviteLink, codeFromInput } from './net.js'
import { MIN, MAX, ROUNDS } from './game.js'
import './style.css'

const Avatar = ({ role, size = 42 }) => <span style={{ width: size, height: size, flex: 'none' }} dangerouslySetInnerHTML={{ __html: cast[role].svg }} />

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {}
  const box = document.createElement('textarea')
  box.value = text
  box.setAttribute('readonly', '')
  box.style.position = 'fixed'
  box.style.left = '-9999px'
  document.body.appendChild(box)
  box.select()
  const ok = document.execCommand('copy')
  box.remove()
  return ok
}

const storeGet = key => { try { return sessionStorage.getItem(key) } catch { return '' } }
const storeSet = (key, value) => { try { sessionStorage.setItem(key, value) } catch {} }

function App() {
  const [name, setName] = useState(() => storeGet('name') || '')
  const [code, setCode] = useState(() => codeFromInput(new URLSearchParams(location.search).get('room') || ''))
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [folded, setFolded] = useState(false)
  const [picked, setPicked] = useState(null)
  const [copied, setCopied] = useState('')
  const room = useRef(null)
  const viewRef = useRef(null)
  viewRef.current = view

  const leave = (message = '') => {
    room.current?.leave?.()
    room.current = null
    setView(null)
    setBusy(false)
    setPicked(null)
    setCopied('')
    setError(message)
    window.onbeforeunload = null
    if (history.state?.rs) history.replaceState(null, '', location.pathname + location.search)
  }

  useEffect(() => { setFolded(false); setPicked(null) }, [view?.round, view?.phase])
  useEffect(() => { if (view) window.onbeforeunload = () => true; else window.onbeforeunload = null }, [view])
  useEffect(() => {
    if (!view) return
    if (!history.state?.rs) history.pushState({ rs: 1 }, '')
    const onPop = () => leave()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [!!view])

  const start = create => {
    const player = name.trim()
    const roomCode = codeFromInput(code)
    if (!player) return setError('Enter your name first.')
    if (!create && roomCode.length !== 6) return setError('Enter the 6-character room code.')
    storeSet('name', player)
    setCode(roomCode)
    setError('')
    setBusy(true)
    room.current?.leave?.()
    const onView = next => { setView(next); setBusy(false); setError('') }
    const onError = message => {
      setError(message)
      setBusy(false)
      if (!viewRef.current) {
        room.current?.leave?.()
        room.current = null
      }
    }
    room.current = create ? host(player, onView, onError) : join(roomCode, player, onView, onError)
  }

  const shareInvite = async () => {
    const url = inviteLink(view.code)
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Ramudu Seetha', text: `Join my Ramudu Seetha room ${view.code}`, url })
        setCopied('Invite ready to send')
        return
      }
    } catch (e) {
      if (e?.name === 'AbortError') return
    }
    const ok = await copyText(url)
    if (ok) return setCopied('Invite link copied')
    const link = document.querySelector('.invite')
    if (link) {
      const range = document.createRange()
      range.selectNodeContents(link)
      const sel = getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
    }
    setCopied('Invite link selected. Copy it to send.')
  }

  if (!view) return <main>
    <div className="duo"><Avatar role={0} size={110} /><Avatar role={1} size={110} /></div>
    <h1>రాముడు సీత<br />Ramudu Seetha</h1>
    <label>Your name<input value={name} maxLength={16} onChange={e => { setName(e.target.value); storeSet('name', e.target.value) }} /></label>
    <button disabled={busy} onClick={() => start(true)}>{busy ? 'Please wait…' : 'Create room'}</button>
    <label>Room code<input value={code} maxLength={120} autoCapitalize="characters" autoCorrect="off" spellCheck="false"
      onChange={e => setCode(e.target.value)} onBlur={() => setCode(codeFromInput(code))} /></label>
    <button disabled={busy} className="alt" onClick={() => start(false)}>{busy ? 'Joining…' : 'Join room'}</button>
    {error && <p role="alert">{error}</p>}
  </main>

  const { phase, players, me, myRole, ramudu, result, round, isHost } = view
  const nameOf = id => players.find(p => p.id === id)?.name
  const over = phase === 'result' && round >= ROUNDS
  const sorted = [...players].sort((a, b) => b.score - a.score)
  const seetha = players.find(p => p.role === 1)
  const invite = inviteLink(view.code)
  return <main>
    <button className="back" onClick={() => history.state?.rs ? history.back() : leave()}>Back</button>
    {error && <p role="alert">{error}</p>}
    {phase === 'lobby' ? <>
      <p>Room code</p><div className="code">{view.code}</div>
      <p className="invite">{invite}</p>
      <button className="alt" onClick={shareInvite}>{navigator.share ? 'Share invite link' : 'Copy invite link'}</button>
      {copied && <p className="ok" role="status">{copied}</p>}
      <p>{players.length} of {MAX} players joined</p>
      {isHost && <p>Keep this page open. Friends can join with the code or invite link.</p>}
    </> : <p>Round {round} of {ROUNDS}</p>}
    {phase === 'play' && <>
      <button className="chit" onClick={() => setFolded(!folded)}>
        {folded ? 'Tap to open your chit' : <><Avatar role={myRole} size={150} /><b>{cast[myRole].name}</b><big>{cast[myRole].points}</big>{myRole === 1 && 'Becomes 1000 if Ramudu guesses wrong'}<small>Tap to fold</small></>}
      </button>
      {me === ramudu ? <>
        <h2>You are Ramudu. Who has Seetha?</h2>
        <div className="grid">{players.filter(p => p.id !== me).map(p =>
          <button key={p.id} className={'facedown' + (picked === p.id ? ' picked' : '')} onClick={() => setPicked(p.id)}>
            <span className="chitback">చీటి</span>
            <span>{p.name}</span>
          </button>)}</div>
        <button disabled={!picked} onClick={() => room.current.guess(picked)}>
          {picked ? `Choose ${nameOf(picked)}` : 'Choose a chit'}
        </button>
      </> : <p>{nameOf(ramudu)} is Ramudu and is looking for Seetha.</p>}
    </>}
    {phase === 'result' && <h1>{over ? `${sorted[0].score === sorted[1].score ? 'It’s a tie!' : sorted[0].name + ' wins!'}` : result.right ? 'Seetha found!' : 'Wrong guess!'}</h1>}
    {phase === 'result' && <p>{nameOf(ramudu)} chose {nameOf(result.target)}.</p>}
    {phase === 'result' && !result.right && seetha && <p className="flip">{seetha.name} is Seetha. 0 → 1000</p>}
    <ul>{sorted.map(p => <li key={p.id}>
      {p.role != null ? <Avatar role={p.role} /> : <span className="badge">{p.name[0]}</span>}
      <span>{p.name}{p.role != null && ` · ${cast[p.role].name}`}{p.online === false && ' (offline)'}</span>
      <b>{p.gained != null && `+${p.gained} `}{p.score}</b>
    </li>)}</ul>
    {isHost ? <button disabled={players.length < MIN} onClick={() => (phase !== 'play' || confirm('Throw away this round and deal again?')) && room.current.deal()}>
      {players.length < MIN ? `Need ${MIN} players` : phase === 'lobby' ? 'Deal the chits' : phase === 'play' ? 'Deal again (if someone left)' : over ? 'Play again' : 'Next round'}
    </button> : phase !== 'play' && <p>Waiting for the host.</p>}
  </main>
}
createRoot(document.getElementById('root')).render(<App />)
