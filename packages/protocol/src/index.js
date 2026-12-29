export const MESSAGE_TYPES = Object.freeze({
  CREATE_ROOM: "create_room",
  ROOM_CREATED: "room_created",
  JOIN_ROOM: "join_room",
  JOIN_REQUESTED: "join_requested",
  JOIN_WAITING: "join_waiting",
  APPROVE_JOIN: "approve_join",
  DENY_JOIN: "deny_join",
  JOIN_APPROVED: "join_approved",
  JOIN_DENIED: "join_denied",
  PEER_READY: "peer_ready",
  SIGNAL: "signal",
  LEAVE_ROOM: "leave_room",
  PEER_DISCONNECTED: "peer_disconnected",
  ERROR: "error",
});

export const SIGNAL_TYPES = Object.freeze([
  "offer",
  "answer",
  "ice_candidate",
]);
