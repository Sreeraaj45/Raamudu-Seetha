import test from 'node:test'
import assert from 'node:assert'
import { newGame, deal, guess, holder, viewFor } from './src/game.js'
const g = deal({ ...newGame(), players: ['a', 'b', 'c'].map(id => ({ id, name: id, score: 0 })) })
const r = holder(g, 0), s = holder(g, 1), other = holder(g, 2)
test('right guess', () => assert.equal(guess(g, r, s).players.find(p => p.id === r).score, 1000))
test('wrong guess gives Seetha 1000', () => assert.equal(guess(g, r, other).players.find(p => p.id === s).score, 1000))
test('only Ramudu can guess', () => assert.equal(guess(g, s, r), g))
test('other chits stay hidden', () => assert.ok(viewFor(g, r).players.every(p => p.role === null)))
