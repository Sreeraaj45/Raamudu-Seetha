import test from 'node:test'
import assert from 'node:assert'
import CATS from './src/show-categories.js'
import { dealShow, canShow, passShow } from './src/show.js'

test('SHOW has 20 categories of 15 names', () => {
  assert.equal(Object.keys(CATS).length, 20)
  for (const [name, list] of Object.entries(CATS)) assert.equal(new Set(list).size, 15, name)
})

test('deal gives four chits each', () => {
  const hands = dealShow(['a', 'b', 'c'], CATS.Cricketers, () => 0.2)
  assert.equal(hands.a.length, 4)
  assert.equal(Object.values(hands).flat().length, 12)
})

test('SHOW needs four matching chits', () => {
  assert.equal(canShow(['Kohli', 'Kohli', 'Kohli', 'Kohli']), true)
  assert.equal(canShow(['Kohli', 'Kohli', 'Kohli', 'Dhoni']), false)
})

test('passed chits move clockwise', () => {
  const next = passShow(
    { a: ['A', 'B', 'C', 'D'], b: ['E', 'F', 'G', 'H'], c: ['I', 'J', 'K', 'L'] },
    ['a', 'b', 'c'],
    { a: 0, b: 1, c: 2 },
  )
  assert.deepEqual(next.a, ['B', 'C', 'D', 'K'])
  assert.deepEqual(next.b, ['E', 'G', 'H', 'A'])
  assert.deepEqual(next.c, ['I', 'J', 'L', 'F'])
})
