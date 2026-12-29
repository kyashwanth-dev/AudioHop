export type SignalType = "offer" | "answer" | "ice_candidate";
export type SignalData =
  | { type: "offer" | "answer"; sdp: string }
  | {
      candidate: string;
      sdpMid?: string | null;
      sdpMLineIndex?: number | null;
      usernameFragment?: string | null;
    };

export type ClientMessage =
  | { type: "create_room"; deviceId: string; deviceName: string }
  | { type: "join_room"; roomCode: string; deviceId: string; deviceName: string }
  | { type: "approve_join" }
  | { type: "deny_join" }
  | { type: "signal"; signalType: SignalType; data: SignalData }
  | { type: "leave_room" };

export type ServerMessage =
  | { type: "room_created"; roomCode: string; expiresAt: string }
  | { type: "join_requested"; deviceId: string; deviceName: string }
  | { type: "join_waiting" }
  | { type: "join_approved" }
  | { type: "join_denied" }
  | { type: "peer_ready"; deviceId: string; deviceName: string }
  | { type: "signal"; signalType: SignalType; data: SignalData }
  | { type: "peer_disconnected" }
  | { type: "error"; code: string; message: string };

export const MESSAGE_TYPES: Readonly<Record<string, string>>;
export const SIGNAL_TYPES: readonly SignalType[];
