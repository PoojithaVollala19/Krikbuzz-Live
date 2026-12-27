import { useCallback, useEffect, useRef, useState } from 'react';

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000];
const MAX_FEED_ROWS = 100;

export function useMatchSocket(matchId = 'demo') {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatError, setChatError] = useState(null);
  const [connectionState, setConnectionState] = useState('connecting');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set());
  const retryAttemptRef = useRef(0);

  const retry = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let ws = null;
    let reconnectTimer = null;

    seenSeqsRef.current = new Set();
    retryAttemptRef.current = 0;

    function connectWebSocket() {
      if (cancelled) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
        matchId
      )}&since=${lastSeqRef.current}`;

      setConnectionState((prev) => (prev === 'live' ? 'live' : 'reconnecting'));
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (cancelled) return;
        retryAttemptRef.current = 0;
        setConnectionState('live');
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch (_) {
          return;
        }

        if (msg.type === 'leaderboard' && Array.isArray(msg.leaderboard)) {
          // Leaderboard updates never touch ball seq or feed rows
          setLeaderboard(msg.leaderboard);
          return;
        }

        if (msg.type === 'commentary' && Number.isInteger(Number(msg.seq)) && msg.text) {
          // Async AI commentary upgrade for a previously sent ball (never modifies lastSeqRef)
          const targetSeq = Number(msg.seq);
          setBalls((prev) =>
            prev.map((b) => (b.seq === targetSeq ? { ...b, commentary: msg.text } : b))
          );
          return;
        }

        if (msg.type === 'chat' && msg.id !== undefined) {
          // Chat messages never touch ball seq or feed rows
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev;
            const next = [
              ...prev,
              {
                id: msg.id,
                matchId: msg.matchId,
                userId: msg.userId,
                name: msg.name,
                text: msg.text,
                createdAt: msg.createdAt,
              },
            ];
            return next.length > 100 ? next.slice(next.length - 100) : next;
          });
          return;
        }

        if (msg.type === 'match_reset') {
          seenSeqsRef.current.clear();
          setBalls([]);
          setMatch((prev) => {
            if (!prev) return prev;
            const nextLoop = msg.loopNum ?? prev.loopNum + 1;
            return {
              ...prev,
              loopNum: nextLoop,
              currentInnings: 1,
              battingTeam: prev.teamHome,
              bowlingTeam: prev.teamAway,
              status: 'live',
              runs: 0,
              wickets: 0,
              overs: '0.0',
              legalBalls: 0,
              runRate: 0,
              target: null,
              resultText: null,
              nextOver: { loopNum: nextLoop, innings: 1, over: 1 },
              batters: { striker: null, nonStriker: null },
              bowler: null,
            };
          });
          return;
        }

        if (msg.type === 'ball' && msg.ball) {
          const seq = Number(msg.seq);
          if (!Number.isInteger(seq)) return;
          if (seq <= lastSeqRef.current || seenSeqsRef.current.has(seq)) {
            return;
          }

          lastSeqRef.current = seq;
          seenSeqsRef.current.add(seq);
          if (seenSeqsRef.current.size > 250) {
            const oldest = seenSeqsRef.current.values().next().value;
            seenSeqsRef.current.delete(oldest);
          }

          setBalls((prev) => [msg.ball, ...prev].slice(0, MAX_FEED_ROWS));

          if (msg.scoreboard) {
            setMatch((prev) => {
              const sb = msg.scoreboard;
              return {
                ...(prev || {}),
                id: matchId,
                runs: sb.runs,
                wickets: sb.wickets,
                overs: sb.overs,
                legalBalls: sb.legalBalls ?? prev?.legalBalls ?? 0,
                runRate: sb.runRate,
                oversLimit: sb.oversLimit ?? prev?.oversLimit ?? 20,
                currentInnings: sb.currentInnings,
                currentOver: sb.currentOver,
                loopNum: sb.loopNum,
                status: sb.status ?? prev?.status ?? 'live',
                target: sb.target !== undefined ? sb.target : prev?.target ?? null,
                battingTeam: sb.battingTeam ?? prev?.battingTeam,
                bowlingTeam: sb.bowlingTeam ?? prev?.bowlingTeam,
                resultText:
                  sb.resultText !== undefined ? sb.resultText : prev?.resultText ?? null,
                lastSeq: seq,
                nextOver: sb.nextOver || prev?.nextOver || null,
                batters: sb.batters || prev?.batters || { striker: null, nonStriker: null },
                bowler: sb.bowler !== undefined ? sb.bowler : prev?.bowler ?? null,
              };
            });
          }
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        setConnectionState('reconnecting');
        const delayIdx = Math.min(retryAttemptRef.current, RECONNECT_DELAYS_MS.length - 1);
        const delayMs = RECONNECT_DELAYS_MS[delayIdx];
        retryAttemptRef.current += 1;
        reconnectTimer = setTimeout(connectWebSocket, delayMs);
      };

      ws.onerror = () => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      };
    }

    async function loadInitial() {
      setLoading(true);
      setError(null);
      setConnectionState('connecting');

      try {
        const matchesRes = await fetch('/api/matches');
        if (!matchesRes.ok) {
          throw new Error(`Failed to load match (${matchesRes.status})`);
        }
        const matchesJson = await matchesRes.json();
        const found = (matchesJson.matches || []).find((m) => m.id === matchId);
        if (!found) {
          throw new Error(`Match "${matchId}" not found`);
        }

        const recentSince = Math.max(0, (found.lastSeq || 0) - 60);
        const [ballsRes, lbRes, chatRes] = await Promise.all([
          fetch(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${recentSince}`),
          fetch(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),
          fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`),
        ]);
        if (!ballsRes.ok) {
          throw new Error(`Failed to load recent balls (${ballsRes.status})`);
        }
        const ballsJson = await ballsRes.json();
        const lbJson = lbRes.ok ? await lbRes.json() : { leaderboard: [] };
        let initialChat = [];
        let initialChatErr = null;
        if (chatRes.ok) {
          const chatJson = await chatRes.json();
          initialChat = chatJson.messages || [];
        } else {
          initialChatErr = `Could not load chat (${chatRes.status})`;
        }
        if (cancelled) return;

        const recentBalls = ballsJson.balls || [];
        for (const b of recentBalls) {
          seenSeqsRef.current.add(b.seq);
        }

        const latestBallSeq =
          recentBalls.length > 0 ? recentBalls[recentBalls.length - 1].seq : 0;
        lastSeqRef.current = Math.max(found.lastSeq || 0, latestBallSeq);

        setMatch(found);
        setBalls([...recentBalls].reverse().slice(0, MAX_FEED_ROWS));
        setLeaderboard(lbJson.leaderboard || []);
        setChatMessages(initialChat);
        setChatError(initialChatErr);
        setLoading(false);

        connectWebSocket();
      } catch (err) {
        if (cancelled) return;
        setError(err.message || 'Could not load match data');
        setConnectionState('error');
        setLoading(false);
      }
    }

    loadInitial();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      }
    };
  }, [matchId, reloadNonce]);

  const reloadChat = useCallback(async () => {
    setChatError(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`);
      if (!res.ok) {
        throw new Error(`Could not load chat (${res.status})`);
      }
      const json = await res.json();
      setChatMessages(json.messages || []);
    } catch (err) {
      setChatError(err.message || 'Could not load chat');
    }
  }, [matchId]);

  return {
    match,
    balls,
    leaderboard,
    chatMessages,
    chatError,
    reloadChat,
    connectionState,
    loading,
    error,
    retry,
  };
}
