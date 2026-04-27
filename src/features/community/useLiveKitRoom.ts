// useLiveKitRoom: thin bridge between the existing VoiceRoomsPanel UI and
// LiveKit Cloud. The hook owns a single `Room` instance and three side-effect
// methods — `connect(roomId)`, `disconnect()`, `setMicEnabled(bool)` — that
// the panel's existing handlers call right after their mock state updates.
//
// Phase 1 scope: verify that real audio flows on join/leave/toggle-mic. The
// hook does NOT replace the mock participants list yet — participant events
// only drive a `remoteParticipantCount` for the status pill.
//
// Architectural note: this hook talks to `/voice/rooms/:id/token` directly via
// `fetch` rather than going through `httpAppGateway.ts`. That gateway is
// typed as `AppServiceContracts` — the token endpoint isn't part of that
// contract (it's an infra-level side-channel, not a domain service), so
// weaving it in would require widening a stable interface for a single
// use-case. We keep it a plain fetch with credentials: 'include' and pull
// the base URL from the same VITE_API_BASE_URL env var the gateway uses.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConnectionState, Room, RoomEvent } from 'livekit-client';

export type VoiceRoomStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error';

type TokenResponse = {
  token: string;
  url: string;
  roomName: string;
  identity: string;
};

function resolveApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configured) {
    return configured.endsWith('/') ? configured.slice(0, -1) : configured;
  }
  // Safe default for local dev — matches the port `npm run api` binds.
  return 'http://127.0.0.1:8787';
}

function mapConnectionState(state: ConnectionState): VoiceRoomStatus {
  switch (state) {
    case ConnectionState.Connecting:
    case ConnectionState.Reconnecting:
      return 'connecting';
    case ConnectionState.Connected:
      return 'connected';
    case ConnectionState.Disconnected:
      return 'disconnected';
    default:
      return 'idle';
  }
}

export function useLiveKitRoom() {
  const [status, setStatus] = useState<VoiceRoomStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [remoteParticipantCount, setRemoteParticipantCount] = useState(0);
  // canPublish mirrors `room.localParticipant.permissions.canPublish`. Phase 2
  // makes this the authoritative gate for the mic toggle: only speakers /
  // hosts (server-issued canPublish: true on the JWT, optionally promoted
  // mid-session via ParticipantPermissionsChanged) can light up the mic.
  const [canPublish, setCanPublish] = useState(false);

  // The live `Room` is held in a ref so re-renders don't reset it; the last
  // roomId is used by `connect()` to short-circuit a redundant reconnect if
  // the caller invokes it twice (cheap defense, not a strict guarantee).
  const roomRef = useRef<Room | null>(null);
  const currentRoomIdRef = useRef<string | null>(null);
  // Flag set on unmount so any in-flight connect() promise that resolves
  // after teardown doesn't mutate state. React strict mode in dev will
  // otherwise yell at us.
  const isMountedRef = useRef(true);

  const apiBaseUrl = useMemo(resolveApiBaseUrl, []);

  const readLocalCanPublish = useCallback((room: Room) => {
    // `localParticipant.permissions` is `ParticipantPermission | undefined`
    // in v2 of the SDK; the canPublish flag mirrors what the server set on
    // the JWT (or whatever updateParticipant just pushed).
    const permissions = (room.localParticipant as unknown as {
      permissions?: { canPublish?: boolean };
    }).permissions;
    return Boolean(permissions?.canPublish);
  }, []);

  const attachRoomEvents = useCallback(
    (room: Room) => {
      const updateParticipantCount = () => {
        if (!isMountedRef.current) return;
        // `room.remoteParticipants` is a Map<identity, RemoteParticipant>. The
        // SDK surface was `participants` in v1 but is `remoteParticipants` in
        // v2 (which the project uses). Fall back through `any` if either
        // surface is missing, since the type surface shifted between minor
        // versions.
        const r = room as unknown as {
          remoteParticipants?: Map<string, unknown>;
          participants?: Map<string, unknown>;
        };
        const map = r.remoteParticipants ?? r.participants;
        const size = typeof map?.size === 'number' ? map.size : 0;
        setRemoteParticipantCount(size);
      };

      room.on(RoomEvent.ParticipantConnected, updateParticipantCount);
      room.on(RoomEvent.ParticipantDisconnected, updateParticipantCount);
      room.on(RoomEvent.ConnectionStateChanged, (state: ConnectionState) => {
        if (!isMountedRef.current) return;
        setStatus(mapConnectionState(state));
      });
      room.on(RoomEvent.Disconnected, () => {
        if (!isMountedRef.current) return;
        setStatus('disconnected');
        setIsMicEnabled(false);
        setRemoteParticipantCount(0);
        setCanPublish(false);
      });
      room.on(RoomEvent.LocalTrackPublished, () => {
        if (!isMountedRef.current) return;
        const enabled = room.localParticipant.isMicrophoneEnabled;
        setIsMicEnabled(Boolean(enabled));
      });
      room.on(RoomEvent.LocalTrackUnpublished, () => {
        if (!isMountedRef.current) return;
        const enabled = room.localParticipant.isMicrophoneEnabled;
        setIsMicEnabled(Boolean(enabled));
      });
      // Server-side promote/demote pushes a permission update through
      // RoomServiceClient.updateParticipant; the SDK delivers it here as a
      // ParticipantPermissionsChanged event on whichever participant changed.
      // We only care about the local one for the canPublish gate.
      room.on(RoomEvent.ParticipantPermissionsChanged, (_prev, participant) => {
        if (!isMountedRef.current) return;
        if (participant && participant !== room.localParticipant) return;
        setCanPublish(readLocalCanPublish(room));
      });
    },
    [readLocalCanPublish],
  );

  const teardownRoom = useCallback(async () => {
    const existing = roomRef.current;
    roomRef.current = null;
    currentRoomIdRef.current = null;
    if (!existing) return;
    try {
      // Remove listeners before disconnect so queued events don't fire
      // after the UI has already reset its own state.
      existing.removeAllListeners();
      await existing.disconnect();
    } catch {
      // Disconnect can throw if we're already disconnected — swallow, the
      // caller only cares that the `Room` is gone.
    }
  }, []);

  const connect = useCallback(
    async (roomId: string) => {
      if (!roomId) return;
      if (!isMountedRef.current) return;

      // Only one room at a time. Tear the old one down before proceeding.
      if (roomRef.current) {
        await teardownRoom();
      }

      if (!isMountedRef.current) return;

      setError(null);
      setStatus('connecting');
      currentRoomIdRef.current = roomId;

      let tokenResponse: TokenResponse;
      try {
        const res = await fetch(`${apiBaseUrl}/voice/rooms/${encodeURIComponent(roomId)}/token`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });
        if (res.status === 503) {
          if (!isMountedRef.current) return;
          setError('Voice rooms are not configured.');
          setStatus('error');
          return;
        }
        if (res.status === 401) {
          if (!isMountedRef.current) return;
          setError('请先登录。');
          setStatus('error');
          return;
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          if (!isMountedRef.current) return;
          setError(text || `HTTP ${res.status}`);
          setStatus('error');
          return;
        }
        tokenResponse = (await res.json()) as TokenResponse;
      } catch (fetchErr) {
        if (!isMountedRef.current) return;
        const message = fetchErr instanceof Error ? fetchErr.message : '无法连接到语音服务。';
        setError(message);
        setStatus('error');
        return;
      }

      if (!isMountedRef.current) return;
      // The user may have called disconnect() while the token request was in
      // flight — if so, don't bother spinning up the Room.
      if (currentRoomIdRef.current !== roomId) {
        return;
      }

      const room = new Room();
      roomRef.current = room;
      attachRoomEvents(room);

      try {
        await room.connect(tokenResponse.url, tokenResponse.token);
        if (!isMountedRef.current || currentRoomIdRef.current !== roomId) {
          await teardownRoom();
          return;
        }
        // Phase 2: seed canPublish from whatever the server-issued JWT granted.
        // Only auto-publish the mic if we're a host/speaker — a plain listener
        // would either silently fail or surface a permission error from the
        // SDK.
        const initialCanPublish = readLocalCanPublish(room);
        setCanPublish(initialCanPublish);
        if (initialCanPublish) {
          // Auto-publish mic on connect. This triggers the browser mic
          // permission prompt on the first join attempt.
          await room.localParticipant.setMicrophoneEnabled(true);
          if (!isMountedRef.current) return;
          setIsMicEnabled(true);
        } else {
          setIsMicEnabled(false);
        }
        setStatus('connected');
      } catch (connectErr) {
        if (!isMountedRef.current) return;
        const message = connectErr instanceof Error ? connectErr.message : '连接语音房间失败。';
        setError(message);
        setStatus('error');
        await teardownRoom();
      }
    },
    [apiBaseUrl, attachRoomEvents, readLocalCanPublish, teardownRoom],
  );

  const disconnect = useCallback(async () => {
    currentRoomIdRef.current = null;
    await teardownRoom();
    if (!isMountedRef.current) return;
    setStatus('disconnected');
    setIsMicEnabled(false);
    setRemoteParticipantCount(0);
    setCanPublish(false);
  }, [teardownRoom]);

  const setMicEnabled = useCallback(async (enabled: boolean) => {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(enabled);
      if (!isMountedRef.current) return;
      setIsMicEnabled(enabled);
    } catch (micErr) {
      if (!isMountedRef.current) return;
      const message = micErr instanceof Error ? micErr.message : '无法切换麦克风状态。';
      setError(message);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      // Fire-and-forget teardown; we can't await in an effect cleanup.
      void teardownRoom();
    };
  }, [teardownRoom]);

  return {
    status,
    error,
    isMicEnabled,
    remoteParticipantCount,
    canPublish,
    connect,
    disconnect,
    setMicEnabled,
  };
}
