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
const CHARACTERS = ['kaito', 'vesper', 'brute', 'mage']
const TEAMS_MIN_PLAYERS = 4 // fewer than this: always free-for-all
const EVENT_KINDS = ['bloodmoon', 'fog', 'relicrain', 'boss'] // must match EVENTS (src/game/config.ts)
const BOSS_HP = 60, BOSS_POINTS = 5, BOSS_MAX_HIT = 4 // hp in combo points (a katana finisher deals 2)
const randomKind = () => RELIC_KINDS[Math.floor(Math.random() * RELIC_KINDS.length)]

// Match rules (env vars override, so tests can run in seconds).
const rules = (env) => ({
  matchMs: Number(env.MATCH_SECONDS || 300) * 1000,
  resetMs: Number(env.RESET_SECONDS || 10) * 1000,
  scoreLimit: Number(env.SCORE_LIMIT || 20),
  teamScoreLimit: Number(env.TEAM_SCORE_LIMIT || 35), // must match TEAMS.scoreLimit (src/game/config.ts)
  eventEveryMs: Number(env.EVENT_EVERY_SECONDS || 90) * 1000,
  eventMs: Number(env.EVENT_SECONDS || 30) * 1000,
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

  async sendRoster() {
    const match = await this.ctx.storage.get('match')
    const settings = await this.settings()
    this.toAll(JSON.stringify({ t: 'roster', players: this.players().map(([, p]) => p), teamPoints: match?.teamPoints, owner: this.ownerId(), settings }))
  }

  /** The room owner: whoever has been connected longest (the first to join; passes on when they leave). */
  ownerId() {
    let best = null
    for (const [, p] of this.players()) if (!best || p.joinedAt < best.joinedAt || (p.joinedAt === best.joinedAt && p.id < best.id)) best = p
    return best?.id ?? 0
  }

  /** Host settings: mode 'auto' (alternate FFA/teams) | 'ffa' | 'teams', match length in minutes (0 = default). */
  async settings() {
    return (await this.ctx.storage.get('settings')) ?? { mode: 'auto', minutes: 0 }
  }

  /** Team for someone joining mid-match: the smaller side. */
  smallerTeam() {
    const n = [0, 0]
    for (const [, p] of this.players()) if (p.team >= 0) n[p.team]++
    return n[0] <= n[1] ? 0 : 1
  }

  standings() {
    return this.players().map(([, p]) => p).sort((a, b) => b.points - a.points || b.kills - a.kills || a.deaths - b.deaths)
  }

  // ---- Matches: first to the score limit, or the leader when time runs out.
  // Modes alternate: free-for-all, then Red vs Blue (if enough players), then free-for-all...

  async startMatch() {
    const prev = await this.ctx.storage.get('match')
    const now = Date.now()
    const players = this.players()
    const set = await this.settings()
    const mode = set.mode === 'auto'
      ? (prev?.mode !== 'teams' && players.length >= TEAMS_MIN_PLAYERS ? 'teams' : 'ffa')
      : set.mode === 'teams' && players.length >= 2 ? 'teams' : 'ffa'
    const matchMs = set.minutes > 0 ? set.minutes * 60000 : rules(this.env).matchMs
    const match = {
      id: (prev?.id ?? 0) + 1, mode, startAt: now, endsAt: now + matchMs, over: false, winner: null,
      teamPoints: [0, 0],
      event: null,
      nextEventAt: now + rules(this.env).eventEveryMs,
      relics: Array.from({ length: RELIC_SLOTS }, () => ({ kind: randomKind(), readyAt: now })),
    }
    // Balanced teams: alternate down the previous match's standings.
    players.sort(([, a], [, b]) => b.points - a.points)
    players.forEach(([w, p], i) => {
      Object.assign(p, { kills: 0, deaths: 0, points: 0, streak: 0, team: mode === 'teams' ? i % 2 : -1 })
      w.serializeAttachment(p)
    })
    await this.ctx.storage.put('match', match)
    await this.ctx.storage.setAlarm(match.endsAt)
    return match
  }

  async endMatch(match) {
    const standings = this.standings()
    match.over = true
    if (match.mode === 'teams') {
      const [red, blue] = match.teamPoints
      match.winnerTeam = red === blue ? -1 : red > blue ? 0 : 1
      match.winner = ['Red team', 'Blue team'][match.winnerTeam] ?? null
    } else match.winner = standings[0]?.name ?? null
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
    await this.sendRoster()
  }

  async addPoint(ws, p) {
    const match = await this.ctx.storage.get('match')
    const n = match?.event?.kind === 'bloodmoon' ? 2 : 1 // Blood Moon: everything scores double
    p.points += n
    ws.serializeAttachment(p)
    if (!match || match.over) return
    const r = rules(this.env)
    if (match.mode === 'teams' && p.team >= 0) {
      match.teamPoints[p.team] += n
      await this.ctx.storage.put('match', match)
      if (match.teamPoints[p.team] >= r.teamScoreLimit) await this.endMatch(match)
    } else if (p.points >= r.scoreLimit) await this.endMatch(match)
  }

  // ---- Map events: one every eventEveryMs, lasting eventMs. Checked on incoming messages
  // (players send state several times a second), so no extra alarm is needed.

  async tickEvent(match) {
    const now = Date.now(), r = rules(this.env)
    if (match.event && now >= match.event.endAt) {
      match.event = null
    } else if (!match.event && now >= (match.nextEventAt ?? Infinity)) {
      const kind = EVENT_KINDS[Math.floor(Math.random() * EVENT_KINDS.length)]
      match.event = { kind, startAt: now, endAt: now + r.eventMs, ...(kind === 'boss' ? { bossHp: BOSS_HP } : {}) }
      match.nextEventAt = now + r.eventEveryMs
      if (kind === 'relicrain') for (const relic of match.relics ?? []) relic.readyAt = now
    } else return
    await this.ctx.storage.put('match', match)
    this.toAll(JSON.stringify({ t: 'event', event: match.event, relics: match.relics, now }))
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
        character: CHARACTERS.includes(m.character) ? m.character : 'kaito',
        kills: 0,
        deaths: 0,
        points: 0,
        streak: 0,
        team: -1,
        lastScore: 0,
        joinedAt: Date.now(),
      }
      ws.serializeAttachment(p)
      let match = await this.ctx.storage.get('match')
      if (!match || (!match.over && match.endsAt < Date.now())) match = await this.startMatch()
      else if (match.mode === 'teams') { p.team = this.smallerTeam(); ws.serializeAttachment(p) }
      ws.send(JSON.stringify({ t: 'welcome', id: p.id, match, now: Date.now() }))
      return await this.sendRoster()
    }

    m.from = me.id
    if (m.t === 'character') { // switching fighter (the client offers this while dead)
      if (!CHARACTERS.includes(m.character)) return
      me.character = m.character
      ws.serializeAttachment(me)
      return await this.sendRoster()
    }
    if (m.t === 'host') return this.hostCommand(ws, me, m)
    if (m.t === 'hit') {
      for (const [w, p] of this.players()) if (p.id === m.to) w.send(JSON.stringify(m))
      return
    }

    const match = await this.ctx.storage.get('match')
    const live = match && !match.over
    if (live) await this.tickEvent(match)
    if (m.t === 'bossHit') { // the event boss: hp lives here, the final blow pays
      const ev = live && match.event
      if (ev?.kind !== 'boss' || !(ev.bossHp > 0)) return
      ev.bossHp = Math.max(0, ev.bossHp - Math.min(BOSS_MAX_HIT, Math.max(0, Number(m.d) || 0)))
      await this.ctx.storage.put('match', match)
      this.toAll(JSON.stringify({ t: 'boss', hp: ev.bossHp, by: me.id }))
      if (ev.bossHp === 0) {
        for (let i = 0; i < BOSS_POINTS; i++) await this.addPoint(ws, me)
        return await this.sendRoster()
      }
      return
    }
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
      return await this.sendRoster()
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
      return await this.sendRoster()
    }
    this.toAll(JSON.stringify(m), ws)
  }

  // ---- Host controls (only the room owner)

  async hostCommand(ws, me, m) {
    if (me.id !== this.ownerId()) return
    const target = this.players().find(([, p]) => p.id === m.id)
    let match = await this.ctx.storage.get('match')
    switch (m.op) {
      case 'settings': {
        const set = await this.settings()
        if (['auto', 'ffa', 'teams'].includes(m.mode)) set.mode = m.mode
        if ([0, 3, 5, 10, 15].includes(m.minutes)) set.minutes = m.minutes
        await this.ctx.storage.put('settings', set)
        break
      }
      case 'team': // move a player to red (0) or blue (1)
        if (!target || match?.mode !== 'teams' || ![0, 1].includes(m.team)) return
        target[1].team = m.team
        target[0].serializeAttachment(target[1])
        break
      case 'shuffle': {
        if (match?.mode !== 'teams') return
        const list = this.players().sort(() => Math.random() - 0.5)
        list.forEach(([w, p], i) => { p.team = i % 2; w.serializeAttachment(p) })
        break
      }
      case 'restart': // start a fresh match right now with the current settings
        match = await this.startMatch()
        this.toAll(JSON.stringify({ t: 'matchStart', match, now: Date.now() }))
        break
      case 'end':
        if (match && !match.over) await this.endMatch(match)
        break
      case 'kick':
        if (!target || target[1].id === me.id) return
        try { target[0].close(4004, 'Removed by the host') } catch { /* gone */ }
        this.toAll(JSON.stringify({ t: 'leave', from: target[1].id }))
        break
      default:
        return
    }
    await this.sendRoster()
  }

  webSocketClose(ws) {
    const p = ws.deserializeAttachment()
    try { ws.close(1000) } catch { /* already closed */ }
    if (!p) return
    this.toAll(JSON.stringify({ t: 'leave', from: p.id }))
    this.sendRoster()
  }
}
