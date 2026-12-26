import test from 'node:test'
import assert from 'node:assert'
import { newGame, deal, guess, timeout, holder, viewFor } from './src/game.js'
const seated = ids => ids.map(id => ({ id, name: id, score: 0, ramuduCount: 0 }))
const g = deal({ ...newGame(), players: seated(['a', 'b', 'c']) })
const r = holder(g, 0), s = holder(g, 1), other = holder(g, 2)
test('right guess', () => assert.equal(guess(g, r, s).players.find(p => p.id === r).score, 1000))
test('wrong guess gives Seetha 1000', () => assert.equal(guess(g, r, other).players.find(p => p.id === s).score, 1000))
test('timeout scores like a miss', () => assert.equal(timeout(g).players.find(p => p.id === s).score, 1000))
test('only Ramudu can guess', () => assert.equal(guess(g, s, r), g))
test('other chits stay hidden', () => assert.ok(viewFor(g, r).players.every(p => p.role === null)))
test('previous Ramudu is not Ramudu again', () => {
  let game = { ...newGame(), players: seated(['a', 'b', 'c', 'd']) }
  let last = null
  for (let i = 0; i < 12; i++) {
    game = deal({ ...game, phase: 'result' })
    const ramudu = holder(game, 0)
    if (last) assert.notEqual(ramudu, last)
    last = ramudu
    game = { ...game, phase: 'result' }
  }
})
test('previous Seetha is not Seetha again', () => {
  let game = { ...newGame(), players: seated(['a', 'b', 'c', 'd']) }
  let last = null
  for (let i = 0; i < 12; i++) {
    game = deal({ ...game, phase: 'result' })
    const seetha = holder(game, 1)
    if (last) assert.notEqual(seetha, last)
    last = seetha
    game = { ...game, phase: 'result' }
  }
})
test('every other player can be chosen as Ramudu', () => {
  const seen = new Set()
  for (let i = 0; i < 80; i++) {
    const start = deal({ ...newGame(), players: seated(['a', 'b', 'c']) })
    const last = holder(start, 0)
    const next = deal({ ...start, phase: 'result' })
    assert.notEqual(holder(next, 0), last)
    seen.add(holder(next, 0))
  }
  assert.ok(seen.size >= 2)
})
test('no player keeps the same role next round', () => {
  let game = deal({ ...newGame(), players: seated(['a', 'b', 'c', 'd']) })
  for (let i = 0; i < 24; i++) {
    const prev = { ...game.roles }
    game = deal({ ...game, phase: 'result' })
    for (const id of ['a', 'b', 'c', 'd']) assert.notEqual(game.roles[id], prev[id])
    game = { ...game, phase: 'result' }
  }
})
test('a new game still changes every role from the last round', () => {
  let game = deal({ ...newGame(), rounds: 3, players: seated(['a', 'b', 'c']) })
  for (let i = 0; i < 2; i++) game = deal({ ...game, phase: 'result' })
  const last = { ...game.roles }
  game = deal({ ...game, phase: 'result', round: 0, roles: last })
  for (const id of ['a', 'b', 'c']) assert.notEqual(game.roles[id], last[id])
})
test('three players do not keep the leftover chit', () => {
  let game = deal({ ...newGame(), players: seated(['a', 'b', 'c']) })
  const leftover = holder(game, 2)
  let moved = false
  for (let i = 0; i < 12; i++) {
    game = deal({ ...game, phase: 'result' })
    if (holder(game, 2) !== leftover) moved = true
    game = { ...game, phase: 'result' }
  }
  assert.equal(moved, true)
})
