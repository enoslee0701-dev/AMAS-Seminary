-- Voice room role state. Phase 2 turns the cosmetic host/speaker/listener
-- flags into authoritative server state: the first joiner of a room becomes
-- the host (who can publish audio), additional joiners default to listeners
-- (canPublish=false at the LiveKit token + RoomServiceClient level), and the
-- host can promote/demote at will. Speaker requests live in their own queue
-- so we can deduplicate per (room, account) without scanning a JSON blob.

CREATE TABLE IF NOT EXISTS voice_room_state (
  roomId TEXT PRIMARY KEY,
  hostAccount TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_room_speakers (
  roomId TEXT NOT NULL,
  account TEXT NOT NULL,
  promotedBy TEXT NOT NULL,
  promotedAt TEXT NOT NULL,
  PRIMARY KEY (roomId, account)
);

CREATE TABLE IF NOT EXISTS voice_room_speaker_requests (
  roomId TEXT NOT NULL,
  account TEXT NOT NULL,
  requestedAt TEXT NOT NULL,
  PRIMARY KEY (roomId, account)
);
