// Relay for online PvP on Cloudflare: one password-protected room (a Durable Object), max 10 players.
// Clients are trusted (friends only): the relay just forwards messages and keeps the scoreboard.
// Uses WebSocket hibernation, so each player's record lives on their socket (serializeAttachment).
import { DurableObject } from 'cloudflare:workers'

const MAX_PLAYERS = 10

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

  webSocketMessage(ws, raw) {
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
      }
      ws.serializeAttachment(p)
      ws.send(JSON.stringify({ t: 'welcome', id: p.id }))
      return this.sendRoster()
    }

    m.from = me.id
    if (m.t === 'hit') {
      for (const [w, p] of this.players()) if (p.id === m.to) w.send(JSON.stringify(m))
      return
    }
    if (m.t === 'died') {
      me.deaths++
      ws.serializeAttachment(me)
      for (const [w, p] of this.players()) if (p.id === m.by) { p.kills++; w.serializeAttachment(p) }
      this.toAll(JSON.stringify(m))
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
