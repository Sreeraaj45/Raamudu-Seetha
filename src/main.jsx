import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import cast from './cast.json'
import { host, join, rejoin, inviteLink, codeFromInput, savedSeat, rememberName, forgetRoom } from './net.js'
import { MIN, MAX, ROUND_CHOICES, TIMER_CHOICES } from './game.js'
import './style.css'

const Avatar = ({ role, size = 42 }) => <span className="avatar" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: cast[role].svg }} />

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

function Scoreboard({ players, me }) {
  const sorted = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  const lead = sorted[0]?.score
  return <ol className="scores">{sorted.map((p, i) =>
    <li key={p.id} className={(p.score === lead && lead > 0 ? 'lead ' : '') + (p.id === me ? 'you' : '')}>
      <b className="rank">{i + 1}</b>
      {p.role != null && <Avatar role={p.role} />}
      <span>
        <strong>{p.name}{p.id === me ? ' · you' : ''}</strong>
        <small>{p.role != null ? cast[p.role].name : 'In the room'}{p.online === false ? ' · offline' : ''}</small>
      </span>
      <em>{p.gained != null && <i>+{p.gained}</i>}{p.score}</em>
    </li>)}</ol>
}

function App() {
  const seat = savedSeat()
  const [name, setName] = useState(() => seat.name || '')
  const [code, setCode] = useState(() => codeFromInput(new URLSearchParams(location.search).get('room') || ''))
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [chitOpen, setChitOpen] = useState(null)
  const [picked, setPicked] = useState(null)
  const [copied, setCopied] = useState('')
  const [left, setLeft] = useState(null)
  const room = useRef(null)
  const viewRef = useRef(null)
  const expired = useRef('')
  viewRef.current = view
  const canRejoin = seat.code && seat.secret && seat.name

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

  useEffect(() => { setChitOpen(null); setPicked(null) }, [view?.round, view?.phase])
  useEffect(() => {
    if (view?.phase !== 'play' || !view.deadline) { setLeft(null); return }
    const tick = () => {
      const secs = Math.max(0, Math.ceil((new Date(view.deadline).getTime() - Date.now()) / 1000))
      setLeft(secs)
      const key = view.code + ':' + view.round
      if (secs === 0 && expired.current !== key) {
        expired.current = key
        room.current?.expire?.()
      }
    }
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [view?.phase, view?.deadline, view?.round, view?.code])
  useEffect(() => {
    if (!view) return
    if (!history.state?.rs) history.pushState({ rs: 1 }, '')
    const onPop = () => leave()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [!!view])

  const start = mode => {
    const player = name.trim()
    const roomCode = codeFromInput(code)
    if (!player) return setError('Enter your name first.')
    if (mode === 'join' && roomCode.length !== 6) return setError('Enter the 6-character room code.')
    rememberName(player)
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
    room.current = mode === 'create' ? host(player, onView, onError) : mode === 'rejoin' ? rejoin(onView, onError) : join(roomCode, player, onView, onError)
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
    setCopied(ok ? 'Invite link copied' : 'Invite link selected. Copy it to send.')
  }

  if (!view) return <main>
    <div className="duo"><Avatar role={0} size={110} /><Avatar role={1} size={110} /></div>
    <h1>రాముడు సీత<br />Ramudu Seetha</h1>
    <label>Your name<input value={name} maxLength={16} onChange={e => { setName(e.target.value); rememberName(e.target.value) }} /></label>
    {canRejoin && <button disabled={busy} onClick={() => start('rejoin')}>{busy ? 'Rejoining…' : `Rejoin room ${seat.code}`}</button>}
    <button disabled={busy} onClick={() => start('create')}>{busy ? 'Please wait…' : 'Create room'}</button>
    <label>Room code<input value={code} maxLength={120} autoCapitalize="characters" autoCorrect="off" spellCheck="false"
      onChange={e => setCode(e.target.value)} onBlur={() => setCode(codeFromInput(code))} /></label>
    <button disabled={busy} className="alt" onClick={() => start('join')}>{busy ? 'Joining…' : 'Join room'}</button>
    {canRejoin && <button className="alt" onClick={() => { forgetRoom(); location.reload() }}>Forget saved room</button>}
    {error && <p role="alert">{error}</p>}
  </main>

  const { phase, players, me, myRole, ramudu, result, round, rounds, timer, isHost } = view
  const nameOf = id => players.find(p => p.id === id)?.name
  const over = phase === 'result' && round >= rounds
  const sorted = [...players].sort((a, b) => b.score - a.score)
  const seetha = players.find(p => p.role === 1)
  const canDeal = players.length >= MIN && timer && (phase !== 'lobby' || rounds)
  return <main>
    <div className="topbar">
      <button className="back" onClick={() => history.state?.rs ? history.back() : leave()}>Back</button>
      <button className="copytop" onClick={shareInvite}>{navigator.share ? 'Share' : 'Copy link'}</button>
      <button className="codechip" onClick={async () => setCopied(await copyText(view.code) ? 'Room code copied' : view.code)}>{view.code}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {copied && <p className="ok" role="status">{copied}</p>}

    {phase === 'lobby' && <>
      <p>{players.length} of {MAX} players joined</p>
      {isHost ? <div className="presets">
        <p>Rounds</p>
        <div>{ROUND_CHOICES.map(n => <button key={n} className={rounds === n ? '' : 'alt'} onClick={() => room.current.setRounds(n)}>{n}</button>)}</div>
        <p>Guess timer</p>
        <div className="timers">{TIMER_CHOICES.map(n => <button key={n} className={timer === n ? '' : 'alt'} onClick={() => room.current.setTimer(n)}>{n}s</button>)}</div>
      </div> : <p>{rounds} rounds · {timer}s to guess</p>}
    </>}

    {phase === 'play' && left != null && <div className="roundtimer" style={{ '--p': timer ? Math.max(0, Math.min(100, left / timer * 100)) : 0 }} aria-label={`${left} seconds left`}>
      <span>{left}</span>
    </div>}
    {phase !== 'lobby' && <p className="roundline">Round {round} of {rounds}</p>}

    {phase === 'play' && <>
      <button className="chit" onClick={() => setChitOpen(!(chitOpen ?? me === ramudu))}>
        {(chitOpen ?? me === ramudu) ? <><Avatar role={myRole} size={150} /><b>{cast[myRole].name}</b><big>{cast[myRole].points}</big>{myRole === 1 && 'Becomes 1000 if Ramudu guesses wrong'}<small>Tap to fold</small></> : 'Tap to open your chit'}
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

    {phase === 'result' && <h1>{over ? `${sorted[0].score === sorted[1].score ? 'It’s a tie!' : sorted[0].name + ' wins!'}` : result?.timeout ? 'Time is up!' : result?.right ? 'Seetha found!' : 'Wrong guess!'}</h1>}
    {phase === 'result' && <p>{result?.timeout ? `${nameOf(ramudu)} did not guess in time.` : `${nameOf(ramudu)} chose ${nameOf(result?.target)}.`}</p>}
    {phase === 'result' && result && !result.right && seetha && <p className="flip">{seetha.name} is Seetha. 0 → 1000</p>}
    {phase === 'result' && isHost && !over && <div className="presets">
      <p>Guess timer for the next round</p>
      <div className="timers">{TIMER_CHOICES.map(n => <button key={n} className={timer === n ? '' : 'alt'} onClick={() => room.current.setTimer(n)}>{n}s</button>)}</div>
    </div>}
    {phase === 'result' && isHost && over && <div className="presets">
      <p>Rounds for the next game</p>
      <div>{ROUND_CHOICES.map(n => <button key={n} className={rounds === n ? '' : 'alt'} onClick={() => room.current.setRounds(n)}>{n}</button>)}</div>
    </div>}

    <Scoreboard players={players} me={me} />
    {isHost ? <button disabled={!canDeal && phase === 'lobby'} onClick={() => (phase !== 'play' || confirm('Throw away this round and deal again?')) && room.current.deal()}>
      {players.length < MIN ? `Need ${MIN} players` : phase === 'lobby' ? 'Deal the chits' : phase === 'play' ? 'Deal again (if someone left)' : over ? 'Play again' : 'Next round'}
    </button> : phase !== 'play' && <p>Waiting for the host.</p>}
  </main>
}
createRoot(document.getElementById('root')).render(<App />)
