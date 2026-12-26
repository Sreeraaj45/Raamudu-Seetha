export const SHOW_MIN = 3, SHOW_MAX = 15

const shuffle = (items, random = Math.random) => {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

export function dealShow(ids, names, random = Math.random) {
  const deck = shuffle(names.slice(0, ids.length).flatMap(n => [n, n, n, n]), random)
  return Object.fromEntries(ids.map((id, i) => [id, deck.slice(i * 4, i * 4 + 4)]))
}

export const canShow = hand => hand?.length === 4 && hand.every(c => c === hand[0])

export function passShow(hands, order, picks) {
  const next = Object.fromEntries(order.map(id => [id, [...hands[id]]]))
  const incoming = Object.fromEntries(order.map(id => [id, []]))
  order.forEach((id, i) => {
    const card = next[id].splice(picks[id], 1)[0]
    incoming[order[(i + 1) % order.length]].push(card)
  })
  for (const id of order) next[id].push(...incoming[id])
  return next
}
