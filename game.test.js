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
    const next = deal({ ...newGame(), phase: 'result', lastRamudu: 'a', players: seated(['a', 'b', 'c']) })
    seen.add(holder(next, 0))
  }
  assert.deepEqual([...seen].sort(), ['b', 'c'])
})
