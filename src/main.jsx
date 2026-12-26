import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import cast from './cast.json'
import { host, join } from './net.js'
import { MIN, MAX, ROUNDS } from './game.js'
import './style.css'

const Avatar = ({ role, size = 42 }) => <span style={{ width: size, height: size, flex: 'none' }} dangerouslySetInnerHTML={{ __html: cast[role].svg }} />

function App() {
  const [name, setName] = useState('')
  const [code, setCode] = useState(new URLSearchParams(location.search).get('room') || '')
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [folded, setFolded] = useState(false)
  const room = useRef(null)
  useEffect(() => { setFolded(false) }, [view?.round])
  useEffect(() => { if (view) window.onbeforeunload = () => true }, [view])
  const start = create => {
    if (!name.trim()) return setError('Enter your name first.')
    if (!create && code.length !== 6) return setError('Enter the 6-character room code.')
    setError(''); setBusy(true)
    room.current = create ? host(name.trim(), setView, setError) : join(code, name.trim(), setView, setError)
  }
  if (!view) return <main>
    <div className="duo"><Avatar role={0} size={110} /><Avatar role={1} size={110} /></div>
    <h1>రాముడు సీత<br />Ramudu Seetha</h1>
    <label>Your name<input value={name} maxLength={16} onChange={e => setName(e.target.value)} /></label>
    <button disabled={busy} onClick={() => start(true)}>Create room</button>
    <label>Room code<input value={code} maxLength={6} onChange={e => setCode(e.target.value.toUpperCase())} /></label>
    <button disabled={busy} className="alt" onClick={() => start(false)}>Join room</button>
    {error && <p role="alert">{error}</p>}
  </main>

  const { phase, players, me, myRole, ramudu, result, round, isHost } = view
  const nameOf = id => players.find(p => p.id === id)?.name
  const over = phase === 'result' && round >= ROUNDS
  const sorted = [...players].sort((a, b) => b.score - a.score)
  return <main>
    {error && <p role="alert">{error}</p>}
    {phase === 'lobby' ? <>
      <p>Room code</p><div className="code">{view.code}</div>
      <button className="alt" onClick={() => navigator.clipboard.writeText(`${location.origin}?room=${view.code}`)}>Copy invite link</button>
      <p>{players.length} of {MAX} players joined</p>
    </> : <p>Round {round} of {ROUNDS}</p>}
    {phase === 'play' && <>
      <button className="chit" onClick={() => setFolded(!folded)}>
        {folded ? 'Tap to open your chit' : <><Avatar role={myRole} size={150} /><b>{cast[myRole].name}</b><big>{cast[myRole].points}</big>{myRole === 1 && 'Becomes 1000 if Ramudu guesses wrong'}<small>Tap to fold</small></>}
      </button>
      {me === ramudu ? <>
        <h2>You are Ramudu. Who has Seetha?</h2>
        <div className="grid">{players.filter(p => p.id !== me).map(p => <button key={p.id} onClick={() => confirm(`Choose ${p.name}?`) && room.current.guess(p.id)}>{p.name}</button>)}</div>
      </> : <p>{nameOf(ramudu)} is Ramudu and is looking for Seetha.</p>}
    </>}
    {phase === 'result' && <h1>{over ? `${sorted[0].score === sorted[1].score ? 'It’s a tie!' : sorted[0].name + ' wins!'}` : result.right ? 'Seetha found!' : 'Wrong guess!'}</h1>}
    {phase === 'result' && <p>{nameOf(ramudu)} chose {nameOf(result.target)}.</p>}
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
