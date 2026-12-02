// Relay for online PvP on Cloudflare: one password-protected room (a Durable Object), max 10 players.
// Clients are trusted (friends only): the relay forwards messages, keeps the scoreboard and runs matches.
// Uses WebSocket hibernation, so each player's record lives on their socket (serializeAttachment)
// and the match lives in Durable Object storage, driven by a single alarm.
import { DurableObject } from 'cloudflare:workers'

const MAX_PLAYERS = 10
const SCORE_COOLDOWN = 4000 // ms: tower/zone points come every 5s; reject anything faster
const RELIC_SLOTS = 6 // must match RELICS.spots.length (src/game/config.ts)
const RELIC_KINDS = ['rage', 'ghost', 'haste', 'mend']
const RELIC_RESPAWN = 30000 // ms
const BOUNTY_STREAK = 3, BOUNTY_POINTS = 2 // must match BOUNTY (src/game/config.ts)
const randomKind = () => RELIC_KINDS[Math.floor(Math.random() * RELIC_KINDS.length)]

// Match rules (env vars override, so tests can run in seconds).
const rules = (env) => ({
  matchMs: Number(env.MATCH_SECONDS || 300) * 1000,
  resetMs: Number(env.RESET_SECONDS || 10) * 1000,
  scoreLimit: Number(env.SCORE_LIMIT || 20),
})

export default {
  fetch(req, env) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Grid relay: connect with a WebSocket', { status: 426 })
    return env.ROOM.get(env.ROOM.idFromName('main')).fetch(req)
  },
}

export class Room extends DurableObject {
  fetch() {
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  /** Joined, open sockets as [ws, player]. */
  players() {
    return this.ctx.getWebSockets()
      .filter((ws) => ws.readyState === WebSocket.OPEN)
      .map((ws) => [ws, ws.deserializeAttachment()])
      .filter(([, p]) => p)
  }

  toAll(data, except) {
    for (const [ws] of this.players()) if (ws !== except) try { ws.send(data) } catch { /* closing */ }
  }

  sendRoster() {
    this.toAll(JSON.stringify({ t: 'roster', players: this.players().map(([, p]) => p) }))
  }

  standings() {
    return this.players().map(([, p]) => p).sort((a, b) => b.points - a.points || b.kills - a.kills || a.deaths - b.deaths)
  }

  // ---- Matches: first to the score limit, or the leader when time runs out.

  async startMatch() {
    const prev = await this.ctx.storage.get('match')
    const now = Date.now()
    const match = {
      id: (prev?.id ?? 0) + 1, startAt: now, endsAt: now + rules(this.env).matchMs, over: false, winner: null,
      relics: Array.from({ length: RELIC_SLOTS }, () => ({ kind: randomKind(), readyAt: now })),
    }
    for (const [w, p] of this.players()) { Object.assign(p, { kills: 0, deaths: 0, points: 0, streak: 0 }); w.serializeAttachment(p) }
    await this.ctx.storage.put('match', match)
    await this.ctx.storage.setAlarm(match.endsAt)
    return match
  }

  async endMatch(match) {
    const standings = this.standings()
    match.over = true
    match.winner = standings[0]?.name ?? null
    match.nextAt = Date.now() + rules(this.env).resetMs
    await this.ctx.storage.put('match', match)
    await this.ctx.storage.setAlarm(match.nextAt)
    this.toAll(JSON.stringify({ t: 'matchEnd', match, standings, now: Date.now() }))
  }

  async alarm() {
    const match = await this.ctx.storage.get('match')
    if (!match) return
    if (this.players().length === 0) return this.ctx.storage.delete('match') // empty room: idle until someone joins
    if (!match.over) return this.endMatch(match) // time's up
    const next = await this.startMatch()
    this.toAll(JSON.stringify({ t: 'matchStart', match: next, now: Date.now() }))
    this.sendRoster()
  }

  async addPoint(ws, p) {
    p.points++
    ws.serializeAttachment(p)
    const match = await this.ctx.storage.get('match')
    if (match && !match.over && p.points >= rules(this.env).scoreLimit) await this.endMatch(match)
  }

  // ---- Messages

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 4096) return
    let m
    try { m = JSON.parse(raw) } catch { return }
    const me = ws.deserializeAttachment()

    if (!me) {
      if (m.t !== 'join') return
      if (!this.env.ROOM_PASSWORD) return ws.close(4003, 'Server password not set')
      if (m.password !== this.env.ROOM_PASSWORD) return ws.close(4001, 'Wrong password')
      const others = this.players()
      if (others.length >= MAX_PLAYERS) return ws.close(4002, 'Room is full (10 players)')
      const p = {
        id: Math.max(0, ...others.map(([, o]) => o.id)) + 1,
        name: String(m.name || 'Player').slice(0, 16),
        character: m.character === 'vesper' ? 'vesper' : 'kaito',
        kills: 0,
        deaths: 0,
        points: 0,
        streak: 0,
        lastScore: 0,
      }
      ws.serializeAttachment(p)
      let match = await this.ctx.storage.get('match')
      if (!match || (!match.over && match.endsAt < Date.now())) match = await this.startMatch()
      ws.send(JSON.stringify({ t: 'welcome', id: p.id, match, now: Date.now() }))
      return this.sendRoster()
    }

    m.from = me.id
    if (m.t === 'hit') {
      for (const [w, p] of this.players()) if (p.id === m.to) w.send(JSON.stringify(m))
      return
    }

    const match = await this.ctx.storage.get('match')
    const live = match && !match.over
    if (m.t === 'died') {
      // Bounty: ending a streak of BOUNTY_STREAK+ pays extra.
      m.bounty = me.streak >= BOUNTY_STREAK ? me.streak : 0
      me.deaths++
      me.streak = 0
      ws.serializeAttachment(me)
      const killer = this.players().find(([, p]) => p.id === m.by && p.id !== me.id)
      if (killer) {
        const [w, p] = killer
        p.kills++
        p.streak = (p.streak || 0) + 1
        m.streak = p.streak
        w.serializeAttachment(p)
      }
      this.toAll(JSON.stringify(m))
      if (killer) for (let i = live ? 1 + (m.bounty ? BOUNTY_POINTS : 0) : 0; i > 0; i--) await this.addPoint(...killer)
      return this.sendRoster()
    }
    if (m.t === 'take') { // relic pickup: first request after it's ready wins
      const r = live && match.relics?.[m.slot]
      if (!r || r.readyAt > Date.now()) return
      const took = r.kind
      r.kind = randomKind()
      r.readyAt = Date.now() + RELIC_RESPAWN
      await this.ctx.storage.put('match', match)
      return this.toAll(JSON.stringify({ t: 'relic', slot: m.slot, kind: r.kind, readyAt: r.readyAt, by: me.id, took, now: Date.now() }))
    }
    if (m.t === 'score') { // holding the tower
      if (!live || Date.now() - me.lastScore < SCORE_COOLDOWN) return
      me.lastScore = Date.now()
      await this.addPoint(ws, me)
      return this.sendRoster()
    }
    this.toAll(JSON.stringify(m), ws)
  }

  webSocketClose(ws) {
    const p = ws.deserializeAttachment()
    try { ws.close(1000) } catch { /* already closed */ }
    if (!p) return
    this.toAll(JSON.stringify({ t: 'leave', from: p.id }))
    this.sendRoster()
  }
}
