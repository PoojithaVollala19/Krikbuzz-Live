const { WebSocketServer, WebSocket } = require('ws');
const { query } = require('./db');
const { formatOvers, calculateRunRate, getNextPredictableTarget } = require('./score');
const { formatBallRow } = require('./simulator');

const CLOSE_CODES = {
  MISSING_MATCH_ID: 4000,
  INVALID_SINCE: 4001,
  MATCH_NOT_FOUND: 4004,
};

function buildScoreboard(ball, match = null, extraStats = null) {
  if (match) {
    return {
      runs: match.runs,
      wickets: match.wickets,
      overs: formatOvers(match.legal_balls),
      legalBalls: match.legal_balls,
      runRate: calculateRunRate(match.runs, match.legal_balls),
      oversLimit: match.overs_limit,
      currentInnings: match.current_innings,
      currentOver: ball.over,
      loopNum: match.loop_num,
      status: match.status,
      target: match.target,
      battingTeam: match.batting_team,
      bowlingTeam: match.bowling_team,
      resultText: match.result_text,
      lastSeq: match.last_seq,
      nextOver: getNextPredictableTarget(match, ball),
      batters: extraStats?.batters || null,
      bowler: extraStats?.bowler || null,
    };
  }

  return {
    runs: ball.scoreRuns,
    wickets: ball.scoreWickets,
    overs: formatOvers(ball.scoreLegalBalls),
    legalBalls: ball.scoreLegalBalls,
    runRate: calculateRunRate(ball.scoreRuns, ball.scoreLegalBalls),
    currentInnings: ball.innings,
    currentOver: ball.over,
    loopNum: ball.loopNum,
    battingTeam: ball.battingTeam,
    lastSeq: ball.seq,
  };
}

function formatBallMessage(ball, match = null, extraStats = null) {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.matchId,
    ball,
    scoreboard: buildScoreboard(ball, match, extraStats),
  };
}

function createWsHub({
  server,
  queryFn = query,
  pingIntervalMs = 30000,
  logger = console,
}) {
  const wss = new WebSocketServer({ noServer: true });
  const rooms = new Map(); // matchId -> Set<client>
  const verifiedMatches = new Map(); // matchId -> expiresAtMs (avoids DB thundering herd on reconnect)

  function removeClient(client) {
    const room = rooms.get(client.matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      rooms.delete(client.matchId);
    }
  }

  function safeSend(client, payloadStr) {
    if (client.ws.readyState !== WebSocket.OPEN) {
      removeClient(client);
      return false;
    }
    try {
      client.ws.send(payloadStr);
      return true;
    } catch (err) {
      logger.warn(`[ws] Send failed for client on match=${client.matchId}: ${err.message}`);
      removeClient(client);
      try {
        client.ws.terminate();
      } catch (_) {}
      return false;
    }
  }

  function broadcastToMatch(matchId, messageObj) {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return;

    const json = JSON.stringify(messageObj);
    for (const client of [...room]) {
      if (client.isCatchingUp) {
        client.buffer.push(messageObj);
        continue;
      }
      if (messageObj.type === 'ball') {
        if (messageObj.seq <= client.lastSentSeq) {
          continue;
        }
        client.lastSentSeq = messageObj.seq;
      }
      safeSend(client, json);
    }
  }

  function broadcastBall(result) {
    if (!result || !result.ball) return;
    const matchId = result.ball.matchId;

    if (result.rolledOver) {
      broadcastToMatch(matchId, {
        type: 'match_reset',
        matchId,
        loopNum: result.match.loop_num,
      });
    }

    broadcastToMatch(
      matchId,
      formatBallMessage(result.ball, result.match, {
        batters: result.batters,
        bowler: result.bowler,
      })
    );
  }

  function closeWithReason(ws, code, message) {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({ type: 'error', code, error: message }));
    } catch (_) {}
    setImmediate(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(code, message);
      }
    });
    const killer = setTimeout(() => {
      if (ws.readyState !== WebSocket.CLOSED) {
        try {
          ws.terminate();
        } catch (_) {}
      }
    }, 1500);
    if (typeof killer.unref === 'function') killer.unref();
  }

  async function handleConnection(ws, request) {
    const url = new URL(request.url, 'http://localhost');
    const matchId = (url.searchParams.get('matchId') || '').trim();
    const sinceRaw = url.searchParams.get('since');

    if (!matchId) {
      closeWithReason(ws, CLOSE_CODES.MISSING_MATCH_ID, 'matchId query parameter is required');
      return;
    }

    let hasSince = false;
    let since = 0;
    if (sinceRaw !== null) {
      const trimmed = sinceRaw.trim();
      if (!/^\d+$/.test(trimmed)) {
        closeWithReason(ws, CLOSE_CODES.INVALID_SINCE, 'Invalid since parameter');
        return;
      }
      since = Number(trimmed);
      if (!Number.isSafeInteger(since) || since < 0) {
        closeWithReason(ws, CLOSE_CODES.INVALID_SINCE, 'Invalid since parameter');
        return;
      }
      hasSince = true;
    }

    let client = null;
    try {
      const cachedUntil = verifiedMatches.get(matchId) || 0;
      if (Date.now() > cachedUntil) {
        const { rows: matchRows } = await queryFn(
          'SELECT id FROM matches WHERE id = $1',
          [matchId]
        );
        if (matchRows.length === 0) {
          closeWithReason(ws, CLOSE_CODES.MATCH_NOT_FOUND, 'Match not found');
          return;
        }
        verifiedMatches.set(matchId, Date.now() + 30_000);
      }

      if (ws.readyState !== WebSocket.OPEN) return;

      client = {
        ws,
        matchId,
        isCatchingUp: hasSince,
        buffer: [],
        lastSentSeq: hasSince ? since : -1,
        isAlive: true,
      };

      if (!rooms.has(matchId)) {
        rooms.set(matchId, new Set());
      }
      rooms.get(matchId).add(client);

      ws.on('pong', () => {
        client.isAlive = true;
      });

      ws.on('message', (data) => {
        try {
          const parsed = JSON.parse(String(data));
          if (parsed && parsed.type === 'ping') {
            safeSend(client, JSON.stringify({ type: 'pong' }));
          }
        } catch (_) {
          // Ignore malformed client messages
        }
      });

      ws.on('close', () => removeClient(client));
      ws.on('error', () => removeClient(client));

      if (!hasSince) {
        // No since provided: client receives only new balls going forward
        return;
      }

      // 1. Buffer is active while we fetch missed balls with seq > since
      const { rows: missedRows } = await queryFn(
        `SELECT * FROM balls
         WHERE match_id = $1 AND seq > $2
         ORDER BY seq ASC`,
        [matchId, since]
      );

      if (ws.readyState !== WebSocket.OPEN) {
        removeClient(client);
        return;
      }

      // 2. Send missed balls from DB in ascending seq order
      for (const row of missedRows) {
        const ball = formatBallRow(row);
        if (ball.seq > client.lastSentSeq) {
          const msg = formatBallMessage(ball);
          if (!safeSend(client, JSON.stringify(msg))) return;
          client.lastSentSeq = ball.seq;
        }
      }

      // 3. Flush buffered live balls without duplicates, then go live
      for (const bufferedMsg of client.buffer) {
        if (bufferedMsg.type === 'ball') {
          if (bufferedMsg.seq <= client.lastSentSeq) {
            continue;
          }
          client.lastSentSeq = bufferedMsg.seq;
        }
        if (!safeSend(client, JSON.stringify(bufferedMsg))) return;
      }

      client.buffer = [];
      client.isCatchingUp = false;
    } catch (err) {
      logger.error(`[ws] Connection error for match=${matchId}: ${err.message}`);
      if (client) removeClient(client);
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Internal server error');
      }
    }
  }

  function onUpgrade(request, socket, head) {
    let pathname = '';
    try {
      const url = new URL(request.url, 'http://localhost');
      pathname = url.pathname;
    } catch (_) {
      socket.destroy();
      return;
    }

    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  }

  wss.on('connection', handleConnection);
  server.on('upgrade', onUpgrade);

  const heartbeatTimer = setInterval(() => {
    for (const room of [...rooms.values()]) {
      for (const client of [...room]) {
        if (!client.isAlive) {
          removeClient(client);
          try {
            client.ws.terminate();
          } catch (_) {}
          continue;
        }
        client.isAlive = false;
        try {
          if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.ping();
          } else {
            removeClient(client);
          }
        } catch (_) {
          removeClient(client);
        }
      }
    }
  }, pingIntervalMs);

  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }

  function close() {
    clearInterval(heartbeatTimer);
    server.off('upgrade', onUpgrade);
    for (const room of rooms.values()) {
      for (const client of room) {
        try {
          client.ws.terminate();
        } catch (_) {}
      }
    }
    rooms.clear();
    verifiedMatches.clear();
    wss.close();
  }

  function getClientCount(matchId) {
    if (matchId) {
      return rooms.get(matchId)?.size || 0;
    }
    let total = 0;
    for (const room of rooms.values()) {
      total += room.size;
    }
    return total;
  }

  return {
    wss,
    broadcastBall,
    broadcastToMatch,
    getClientCount,
    close,
  };
}

module.exports = {
  CLOSE_CODES,
  createWsHub,
  formatBallMessage,
};
