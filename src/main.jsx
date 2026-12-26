import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import cast from './cast.json'
import CATS from './show-categories.js'
import { canShow, SHOW_MIN, SHOW_MAX } from './show.js'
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

function usePortrait() {
  const read = () => window.matchMedia('(orientation: portrait)').matches
  const [portrait, setPortrait] = useState(read)
  useEffect(() => {
    const mq = window.matchMedia('(orientation: portrait)')
    const on = () => setPortrait(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return portrait
}

function seatStatus(p, hostId, phase, turn) {
  if (!p.online) return 'Offline'
  if (p.out) return 'Out'
  if (phase === 'lobby') return p.ready || p.id === hostId ? 'Ready' : 'Waiting'
  if (phase === 'play') return p.id === turn ? 'Passing' : 'Waiting'
  if (phase === 'react') return p.reacted ? 'Reacted' : 'Waiting'
  return 'In'
}

function placeSeats(others) {
  const n = others.length
  if (n <= 1) return { left: [], top: others, right: [] }
  if (n === 2) return { left: [others[0]], top: [], right: [others[1]] }
  const side = Math.max(1, Math.round(n / 4))
  return { left: others.slice(0, side), top: others.slice(side, n - side), right: others.slice(n - side) }
}

function Seat({ player, hostId, phase, me, turn }) {
  const status = seatStatus(player, hostId, phase, turn)
  const tone = status === 'Passing' || status === 'Ready' || status === 'Reacted' ? 'good' : status === 'Waiting' ? 'wait' : 'mute'
  return <div className={'seat' + (player.id === me ? ' you' : '') + (player.out ? ' out' : '')}>
    <b>{player.name.slice(0, 1).toUpperCase()}</b>
    <span>{player.name}{player.id === me ? ' · you' : ''}</span>
    <small className={tone}>● {status}</small>
  </div>
}

function SeatRow({ players, hostId, phase, me, turn }) {
  return players.map(p => <Seat key={p.id} player={p} hostId={hostId} phase={phase} me={me} turn={turn} />)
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
  const [custom, setCustom] = useState('')
  const [game, setGame] = useState('')
  const [wantCustom, setWantCustom] = useState(false)
  const [slot, setSlot] = useState(null)
  const portrait = usePortrait()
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
    setCustom('')
    setWantCustom(false)
    setError(message)
    window.onbeforeunload = null
    if (history.state?.rs) history.replaceState(null, '', location.pathname + location.search)
  }

  useEffect(() => { setChitOpen(null); setPicked(null); setSlot(null); setError('') }, [view?.round, view?.phase, view?.game, view?.picked, view?.hand?.join('|')])
  useEffect(() => {
    const ticking = view?.deadline && (view.phase === 'play' || view.phase === 'react')
    if (!ticking) { setLeft(null); return }
    const tick = () => {
      const secs = Math.max(0, Math.ceil((new Date(view.deadline).getTime() - Date.now()) / 1000))
      setLeft(secs)
      const key = view.code + ':' + view.phase + ':' + view.round + ':' + view.deadline
      if (secs === 0 && expired.current !== key) {
        expired.current = key
        if (view.game === 'show') room.current?.pulse?.()
        else room.current?.expire?.()
      }
    }
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [view?.phase, view?.deadline, view?.round, view?.code, view?.game])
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
    if (mode === 'create' && !game) return setError('Pick Ramudu Seetha or SHOW.')
    if (mode === 'join' && roomCode.length !== 6) return setError('Enter the 6-character room code.')
    rememberName(player)
    setCode(roomCode)
    setError('')
    setBusy(true)
    room.current?.leave?.()
    const onView = next => { setView(next); setBusy(false) }
    const onError = message => {
      setError(message)
      setBusy(false)
      if (!viewRef.current) {
        room.current?.leave?.()
        room.current = null
      }
    }
    room.current = mode === 'create' ? host(player, game, onView, onError) : mode === 'rejoin' ? rejoin(onView, onError) : join(roomCode, player, onView, onError)
  }

  const shareInvite = async () => {
    const url = inviteLink(view.code)
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Chit Games', text: `Join my room ${view.code}`, url })
        setCopied('Invite ready to send')
        return
      }
    } catch (e) {
      if (e?.name === 'AbortError') return
    }
    const ok = await copyText(url)
    setCopied(ok ? 'Invite link copied' : 'Invite link selected. Copy it to send.')
  }

  if (!view) return <main className="landing">
    <div className="pair">
      <button type="button" className={'gamechit' + (game === 'ramudu' ? ' picked' : '')} aria-pressed={game === 'ramudu'} onClick={() => { setGame('ramudu'); setError('') }}>
        <div className="duo"><Avatar role={0} size={64} /><Avatar role={1} size={64} /></div>
        <strong>Ramudu Seetha</strong>
        <small>Find who has Seetha. 3–10 players.</small>
      </button>
      <button type="button" className={'gamechit' + (game === 'show' ? ' picked' : '')} aria-pressed={game === 'show'} onClick={() => { setGame('show'); setError('') }}>
        <div className="fan" aria-hidden="true"><span>Kohli</span><span>Kohli</span><span>Kohli</span><span>Kohli</span></div>
        <strong>SHOW</strong>
        <small>Collect four matching names. 3–15 players.</small>
      </button>
    </div>
    <h1>రెండు చీటీ ఆటలు<br />Two chit games</h1>
    <p>Pick a game, then create a room.</p>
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
  const choosing = phase === 'lobby' && view.game !== 'ramudu' && view.game !== 'show'
  const showGame = view.game === 'show'
  const ramuduGame = view.game === 'ramudu' || (!choosing && !showGame)
  const over = phase === 'result' && round >= rounds
  const sorted = [...players].sort((a, b) => b.score - a.score)
  const seetha = players.find(p => p.role === 1)
  const canDeal = players.length >= MIN && timer && (phase !== 'lobby' || rounds)
  const mine = players.find(p => p.id === me)
  const hand = view.hand || []
  const names = view.showNames?.length ? view.showNames : (CATS[view.showCategory] || [])
  const categories = view.showCategories?.length ? view.showCategories : Object.keys(CATS)
  const hostId = view.host || (isHost ? me : null)

  if (showGame) {
    const others = (() => {
      const i = players.findIndex(p => p.id === me)
      if (i < 0) return players
      return [...players.slice(i + 1), ...players.slice(0, i)]
    })()
    const seats = placeSeats(others)
    const live = players.filter(p => !p.out)
    const liveAt = live.findIndex(p => p.id === me)
    const passTo = liveAt >= 0 && live.length ? live[(liveAt + 1) % live.length] : null
    const counts = hand.reduce((all, name) => (all[name] = (all[name] || 0) + 1, all), {})
    const chosen = slot != null ? hand[slot] : null
    const myTurn = phase === 'play' && view.turn === me && !mine?.out
    const turnPassTo = (() => {
      const at = live.findIndex(p => p.id === view.turn)
      return at >= 0 && live.length ? live[(at + 1) % live.length] : passTo
    })()
    const showOver = phase === 'result' && round >= rounds
    const leaders = players.filter(p => p.score === Math.max(...players.map(p => p.score)))
    const tableTitle = phase === 'result' ? (showOver ? (leaders.length > 1 ? 'It’s a tie!' : `${leaders[0].name} wins!`) : `${nameOf(result?.shower || view.shower)} called SHOW`)
      : phase === 'lobby' ? (view.showCategory || 'Animals')
      : phase === 'react' ? `${nameOf(view.shower)} called SHOW`
      : myTurn ? (chosen ? `Pass ${chosen}` : 'Choose a chit to pass')
      : `${nameOf(view.turn) || 'Someone'} is passing`
    const tableHint = phase === 'lobby' ? `${players.length} of ${SHOW_MAX} at the table · ${rounds} rounds`
      : phase === 'react' ? (left != null ? `${left} seconds to react` : 'React now')
      : phase === 'result' ? (showOver ? 'Highest score after every round' : `Round ${round} of ${rounds} scored`)
      : myTurn ? (turnPassTo ? `Clockwise to ${turnPassTo.name} ↻` : 'Pass clockwise')
      : turnPassTo ? `Then clockwise to ${turnPassTo.name}`
      : 'Wait for your turn'
    const askRotate = () => {
      const lock = screen.orientation?.lock?.bind(screen.orientation)
      if (lock) lock('landscape').catch(() => {})
    }
    return <>
      {portrait && <div className="rotategate" role="dialog" aria-modal="true" aria-labelledby="rotate-title">
        <div className="phoneflip" aria-hidden="true" />
        <h1 id="rotate-title">Rotate your phone</h1>
        <p>Turn it sideways. Everyone plays SHOW at this table in landscape.</p>
        <button type="button" onClick={askRotate}>I’ve rotated</button>
      </div>}
      <main className="showdesk">
        <header className="deskhead">
          <div className="deskbrand">
            <button type="button" className="deskback" onClick={() => history.state?.rs ? history.back() : leave()}>Back</button>
            <i aria-hidden="true" />
            <b>SHOW</b>
          </div>
          <div className="desktools">
            <button type="button" className="desklink" onClick={shareInvite}>{navigator.share ? 'Share' : 'Copy link'}</button>
            <span>{phase === 'lobby' ? 'Lobby' : `Round ${round} of ${rounds}`} · {view.code}</span>
          </div>
        </header>
        {error && <p className="desknote" role="alert">{error}</p>}
        {copied && <p className="desknote" role="status">{copied}</p>}
        <div className="seattop"><SeatRow players={seats.top} hostId={hostId} phase={phase} me={me} turn={view.turn} /></div>
        <div className="tablemid">
          <div className="seatside">{seats.left.length ? <SeatRow players={seats.left} hostId={hostId} phase={phase} me={me} turn={view.turn} /> : others.length === 0 && mine ? <Seat player={mine} hostId={hostId} phase={phase} me={me} turn={view.turn} /> : null}</div>
          <div className="tablefelt">
            <h1>{tableTitle}</h1>
            <p>{tableHint}</p>
            {(phase === 'react' || phase === 'play') && left != null && <strong>{left}</strong>}
          </div>
          <div className="seatside">{seats.right.length ? <SeatRow players={seats.right} hostId={hostId} phase={phase} me={me} turn={view.turn} /> : null}</div>
        </div>
        {phase === 'lobby' && <>
          {isHost ? <div className="desksetup">
            <label>Category
              <select value={wantCustom || view.showCategory === 'Custom' ? 'Custom' : (view.showCategory || 'Animals')} onChange={e => {
                if (e.target.value === 'Custom') setWantCustom(true)
                else { setWantCustom(false); room.current.showSetup(e.target.value, null) }
              }}>
                {categories.map(c => <option key={c}>{c}</option>)}
                <option>Custom</option>
              </select>
            </label>
            {(wantCustom || view.showCategory === 'Custom') && <>
              <label>Custom names
                <input value={custom} placeholder="Comma separated names" onChange={e => setCustom(e.target.value)} />
              </label>
              <button type="button" className="deskghost" onClick={() => room.current.showSetup(null, custom.split(','))}>Use custom names</button>
            </>}
            <div className="deskrounds">{ROUND_CHOICES.map(n =>
              <button key={n} type="button" className={rounds === n ? '' : 'deskghost'} onClick={() => room.current.setRounds(n)}>{n}</button>)}</div>
          </div> : <p className="desknote">{view.showCategory || 'Animals'} · {rounds} rounds · waiting to start</p>}
          {view.showCategory === 'Custom' && <p className="desknames">{(view.showNames || []).join(', ')}</p>}
          {view.showCategory !== 'Custom' && names.length > 0 && <p className="desknames">{names.slice(0, Math.max(players.length, SHOW_MIN)).join(', ')}</p>}
        </>}
        {phase === 'result' && <ol className="deskscores">{[...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).map(p =>
          <li key={p.id}><span>{p.name}</span><b>{p.gained ? `+${p.gained}` : '+0'}</b><em>{p.score}</em></li>)}</ol>}
        {phase === 'play' && !mine?.out && <div className={'deskhand' + (hand.length > 4 ? ' many' : '')}>{hand.map((card, i) =>
          <button key={i + '-' + card} type="button" className={'deskchit' + (slot === i ? ' on' : '') + (counts[card] === 1 ? ' odd' : '')} disabled={!myTurn} aria-pressed={slot === i} onClick={() => setSlot(i)}>
            <i />
            <b>{card}</b>
            <small>SHOW</small>
          </button>)}</div>}
        <div className="deskacts">
          {phase === 'lobby' && (isHost
            ? <button type="button" disabled={players.length < SHOW_MIN} onClick={() => room.current.showStart()}>{players.length < SHOW_MIN ? `Need ${SHOW_MIN} players` : 'Start game'}</button>
            : <button type="button" onClick={() => room.current.showReady()}>{mine?.ready ? 'Not ready' : 'I’m ready'}</button>)}
          {phase === 'play' && !mine?.out && <>
            <button type="button" disabled={!myTurn || slot == null} onClick={() => room.current.showPick(slot)}>{!myTurn ? 'Wait for your turn' : chosen ? `Pass ${chosen}` : 'Pass a chit'}</button>
            <button type="button" className="deskghost" disabled={!canShow(hand)} onClick={() => room.current.showCall()}>SHOW</button>
          </>}
          {phase === 'react' && !mine?.out && <button type="button" className="deskreact" disabled={mine?.reacted} onClick={() => room.current.showReact()}>{mine?.reacted ? 'Reacted' : 'REACT'}</button>}
          {phase === 'result' && isHost && !showOver && <button type="button" onClick={() => room.current.showNext()}>Next round</button>}
          {phase === 'result' && isHost && showOver && <button type="button" onClick={() => room.current.showRestart()}>Play again</button>}
          {phase === 'result' && !isHost && <p className="desknote">Waiting for the host.</p>}
          {isHost && phase !== 'lobby' && <button type="button" className="deskghost" onClick={() => confirm('Return everyone to the lobby?') && room.current.showRestart()}>Restart game</button>}
        </div>
      </main>
    </>
  }

  return <main>
    <div className="topbar">
      <button className="back" onClick={() => history.state?.rs ? history.back() : leave()}>Back</button>
      <button className="copytop" onClick={shareInvite}>{navigator.share ? 'Share' : 'Copy link'}</button>
      <button className="codechip" onClick={async () => setCopied(await copyText(view.code) ? 'Room code copied' : view.code)}>{view.code}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {copied && <p className="ok" role="status">{copied}</p>}

    {choosing && <>
      <h2>Choose a game</h2>
      <p>{players.length} of {SHOW_MAX} players joined</p>
      {isHost ? <div className="games">
        <button onClick={() => room.current.setGame('ramudu')}>Ramudu Seetha<small>3–10 players · hidden chits</small></button>
        <button onClick={() => room.current.setGame('show')}>SHOW<small>3–15 players · four matching chits</small></button>
      </div> : <p>Waiting for the host to choose a game.</p>}
      <Scoreboard players={players} me={me} />
    </>}

    {ramuduGame && phase === 'lobby' && <>
      <p>{players.length} of {MAX} players joined</p>
      {isHost ? <div className="presets">
        <p>Rounds</p>
        <div>{ROUND_CHOICES.map(n => <button key={n} className={rounds === n ? '' : 'alt'} onClick={() => room.current.setRounds(n)}>{n}</button>)}</div>
        <p>Guess timer</p>
        <div className="timers">{TIMER_CHOICES.map(n => <button key={n} className={timer === n ? '' : 'alt'} onClick={() => room.current.setTimer(n)}>{n}s</button>)}</div>
      </div> : <p>{rounds} rounds · {timer}s to guess</p>}
    </>}

    {ramuduGame && phase === 'play' && left != null && <div className="roundtimer" style={{ '--p': timer ? Math.max(0, Math.min(100, left / timer * 100)) : 0 }} aria-label={`${left} seconds left`}>
      <span>{left}</span>
    </div>}
    {ramuduGame && phase !== 'lobby' && <p className="roundline">Round {round} of {rounds}</p>}

    {ramuduGame && phase === 'play' && <>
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

    {ramuduGame && phase === 'result' && <h1>{over ? `${sorted[0].score === sorted[1].score ? 'It’s a tie!' : sorted[0].name + ' wins!'}` : result?.timeout ? 'Time is up!' : result?.right ? 'Seetha found!' : 'Wrong guess!'}</h1>}
    {ramuduGame && phase === 'result' && <p>{result?.timeout ? `${nameOf(ramudu)} did not guess in time.` : `${nameOf(ramudu)} chose ${nameOf(result?.target)}.`}</p>}
    {ramuduGame && phase === 'result' && result && !result.right && seetha && <p className="flip">{seetha.name} is Seetha. 0 → 1000</p>}
    {ramuduGame && phase === 'result' && isHost && !over && <div className="presets">
      <p>Guess timer for the next round</p>
      <div className="timers">{TIMER_CHOICES.map(n => <button key={n} className={timer === n ? '' : 'alt'} onClick={() => room.current.setTimer(n)}>{n}s</button>)}</div>
    </div>}
    {ramuduGame && phase === 'result' && isHost && over && <div className="presets">
      <p>Rounds for the next game</p>
      <div>{ROUND_CHOICES.map(n => <button key={n} className={rounds === n ? '' : 'alt'} onClick={() => room.current.setRounds(n)}>{n}</button>)}</div>
    </div>}

    {ramuduGame && <Scoreboard players={players} me={me} />}

    {ramuduGame && (isHost ? <button disabled={!canDeal && phase === 'lobby'} onClick={() => (phase !== 'play' || confirm('Throw away this round and deal again?')) && room.current.deal()}>
      {players.length < MIN ? `Need ${MIN} players` : phase === 'lobby' ? 'Deal the chits' : phase === 'play' ? 'Deal again (if someone left)' : over ? 'Play again' : 'Next round'}
    </button> : phase !== 'play' && <p>Waiting for the host.</p>)}
  </main>
}
createRoot(document.getElementById('root')).render(<App />)
