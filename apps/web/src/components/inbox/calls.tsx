"use client";

import { Alert, Button } from "@verasjuris/ui";
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { inbox, type CallState } from "../../lib/inbox";
import { hubError, isApiFailure } from "../../lib/integration-hub";

const ICE: RTCConfiguration = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
};
type Peer = {
  session: string;
  connection: RTCPeerConnection;
  waiting: RTCIceCandidateInit[];
};
type Remote = { userId: string; name: string; stream: MediaStream | null; state: string };

const Context = createContext<{
  call: (threadId: string, video: boolean) => void;
  busy: boolean;
}>({ call: () => undefined, busy: false });
export const useCalls = () => useContext(Context);

function Tile({
  stream,
  name,
  muted,
}: {
  stream: MediaStream | null;
  name: string;
  muted: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  });
  return (
    <figure className="vj-call-tile">
      {/* biome-ignore lint/a11y/useMediaCaption: conversa ao vivo, sem legenda. */}
      <video ref={ref} autoPlay playsInline muted={muted} />
      <figcaption>{name}</figcaption>
    </figure>
  );
}

/** Chamadas de voz e vídeo em qualquer tela do ambiente. */
export function CallProvider({ children }: { children: ReactNode }) {
  const [ringing, setRinging] = useState<{ id: string; video: boolean; from: string } | null>(null);
  const [state, setState] = useState<CallState | null>(null);
  const [remotes, setRemotes] = useState<Remote[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(true);
  const [mine, setMine] = useState<MediaStream | null>(null);
  const local = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, Peer>());
  const last = useRef(0);
  const current = useRef<string | null>(null);

  const stop = useCallback(() => {
    current.current = null;
    for (const peer of peers.current.values()) peer.connection.close();
    peers.current.clear();
    for (const track of local.current?.getTracks() ?? []) track.stop();
    local.current = null;
    last.current = 0;
    setMine(null);
    setRemotes([]);
    setState(null);
  }, []);

  /** Uma conexão por pessoa. Quem tem o código menor faz a oferta; assim os dois não falam juntos. */
  const reconcile = useCallback(async (next: CallState) => {
    const send = (to: string, payload: Record<string, unknown>) =>
      void inbox.signal(next.id, to, payload);
    const own = next.people.find((person) => person.userId === next.me)?.session ?? "";
    const others = next.people.filter((person) => person.userId !== next.me);
    for (const [userId, peer] of peers.current) {
      if (!others.some((one) => one.userId === userId && one.session === peer.session)) {
        peer.connection.close();
        peers.current.delete(userId);
        setRemotes((all) => all.filter((item) => item.userId !== userId));
      }
    }
    for (const person of others) {
      if (peers.current.has(person.userId)) continue;
      const connection = new RTCPeerConnection(ICE);
      const peer: Peer = { session: person.session, connection, waiting: [] };
      peers.current.set(person.userId, peer);
      const update = (change: Partial<Remote>) =>
        setRemotes((all) => [
          ...all.filter((item) => item.userId !== person.userId),
          {
            userId: person.userId,
            name: person.name,
            stream: null,
            state: "new",
            ...all.find((item) => item.userId === person.userId),
            ...change,
          },
        ]);
      update({ stream: null, state: "new" });
      for (const track of local.current?.getTracks() ?? []) {
        connection.addTrack(track, local.current!);
      }
      connection.ontrack = (event) => update({ stream: event.streams[0] ?? null });
      connection.onconnectionstatechange = () => update({ state: connection.connectionState });
      connection.onicecandidate = (event) => {
        if (event.candidate) send(person.userId, { s: own, ice: event.candidate.toJSON() });
      };
      if (next.me < person.userId) {
        await connection.setLocalDescription(await connection.createOffer());
        send(person.userId, { s: own, sdp: connection.localDescription!.toJSON() });
      }
    }
    for (const signal of next.signals) {
      last.current = Math.max(last.current, signal.id);
      const peer = peers.current.get(signal.from);
      const payload = signal.payload as {
        s?: string;
        sdp?: RTCSessionDescriptionInit;
        ice?: RTCIceCandidateInit;
      };
      // Sinal de uma entrada antiga da mesma pessoa não vale.
      if (!peer || payload.s !== peer.session) continue;
      if (payload.sdp) {
        await peer.connection.setRemoteDescription(payload.sdp);
        for (const ice of peer.waiting.splice(0)) await peer.connection.addIceCandidate(ice);
        if (payload.sdp.type === "offer") {
          await peer.connection.setLocalDescription(await peer.connection.createAnswer());
          send(signal.from, { s: own, sdp: peer.connection.localDescription!.toJSON() });
        }
      } else if (payload.ice) {
        if (peer.connection.remoteDescription) await peer.connection.addIceCandidate(payload.ice);
        else peer.waiting.push(payload.ice);
      }
    }
  }, []);

  const run = useCallback(
    async (first: CallState) => {
      current.current = first.id;
      setState(first);
      let next: CallState = first;
      while (current.current === first.id) {
        try {
          await reconcile(next);
        } catch (problem) {
          console.error("chamada", problem);
        }
        const settled =
          peers.current.size > 0 &&
          [...peers.current.values()].every(
            (peer) => peer.connection.connectionState === "connected",
          );
        await new Promise((done) => window.setTimeout(done, settled ? 3_000 : 900));
        if (current.current !== first.id) return;
        const res = await inbox.call(first.id, last.current);
        // Falha de rede passageira não derruba a conversa, que vai de aparelho a aparelho.
        if (isApiFailure(res)) {
          next = { ...next, signals: [] };
          continue;
        }
        if (res.ended) return stop();
        next = res;
        setState(res);
      }
    },
    [reconcile, stop],
  );

  const enter = useCallback(
    async (video: boolean, open: () => ReturnType<typeof inbox.join>) => {
      setError(null);
      setRinging(null);
      setMuted(false);
      setCamera(video);
      try {
        local.current = await navigator.mediaDevices.getUserMedia({ audio: true, video });
      } catch {
        return setError(video ? "Libere o microfone e a câmera." : "Libere o microfone.");
      }
      setMine(local.current);
      const res = await open();
      if (isApiFailure(res)) {
        stop();
        return setError(hubError(res));
      }
      void run(res);
    },
    [run, stop],
  );
  const call = useCallback(
    (threadId: string, video: boolean) => {
      if (!current.current) void enter(video, () => inbox.startCall(threadId, video));
    },
    [enter],
  );
  const leave = useCallback(async () => {
    const id = current.current;
    stop();
    if (id) await inbox.leaveCall(id);
  }, [stop]);

  useEffect(() => {
    const look = async () => {
      if (current.current || document.visibilityState !== "visible") return;
      const res = await inbox.incoming();
      if (!isApiFailure(res)) setRinging(res.items[0] ?? null);
    };
    void look();
    const timer = window.setInterval(() => void look(), 10_000);
    const bye = () => {
      if (current.current) void inbox.leaveCall(current.current);
    };
    window.addEventListener("pagehide", bye);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", bye);
    };
  }, []);

  const failed = remotes.some((item) => item.state === "failed");
  const flip = (kind: "audio" | "video", on: boolean) => {
    for (const track of local.current?.getTracks() ?? [])
      if (track.kind === kind) track.enabled = on;
  };
  return (
    <Context.Provider value={{ call, busy: state !== null }}>
      {children}
      {error && !state ? (
        <div className="vj-call-ring" role="alert">
          <Alert tone="error" title={error} />
          <Button variant="ghost" onClick={() => setError(null)}>
            Fechar
          </Button>
        </div>
      ) : null}
      {ringing && !state ? (
        <div className="vj-call-ring" role="alertdialog" aria-label="Chamada recebida">
          <p>
            <strong>{ringing.from}</strong> está ligando
            {ringing.video ? " com vídeo" : ""}.
          </p>
          <div className="vj-inline-actions">
            <Button onClick={() => void enter(ringing.video, () => inbox.join(ringing.id))}>
              Atender
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void inbox.leaveCall(ringing.id);
                setRinging(null);
              }}
            >
              Recusar
            </Button>
          </div>
        </div>
      ) : null}
      {state ? (
        <section className="vj-call" aria-label="Chamada em andamento">
          <p role="status">
            {remotes.some((item) => item.state === "connected")
              ? "Conectado"
              : state.answered
                ? "Conectando"
                : "Chamando"}
          </p>
          {failed ? (
            <Alert tone="warning" title="A rede de um dos lados bloqueou a ligação direta">
              Tente em outra rede, como o 4G.
            </Alert>
          ) : null}
          <div className="vj-call-grid">
            {remotes.map((item) => (
              <Tile key={item.userId} stream={item.stream} name={item.name} muted={false} />
            ))}
            {state.video ? <Tile stream={mine} name="Você" muted /> : null}
          </div>
          <div className="vj-inline-actions">
            <Button
              variant="secondary"
              aria-pressed={muted}
              onClick={() => {
                flip("audio", muted);
                setMuted(!muted);
              }}
            >
              {muted ? (
                <MicOff size={18} aria-hidden="true" />
              ) : (
                <Mic size={18} aria-hidden="true" />
              )}
              {muted ? "Ligar som" : "Silenciar"}
            </Button>
            {state.video ? (
              <Button
                variant="secondary"
                aria-pressed={!camera}
                onClick={() => {
                  flip("video", !camera);
                  setCamera(!camera);
                }}
              >
                {camera ? (
                  <Video size={18} aria-hidden="true" />
                ) : (
                  <VideoOff size={18} aria-hidden="true" />
                )}
                {camera ? "Desligar câmera" : "Ligar câmera"}
              </Button>
            ) : null}
            <Button variant="danger" onClick={() => void leave()}>
              <PhoneOff size={18} aria-hidden="true" /> Encerrar
            </Button>
          </div>
        </section>
      ) : null}
    </Context.Provider>
  );
}

export function CallButtons({ threadId }: { threadId: string }) {
  const { call, busy } = useCalls();
  return (
    <>
      <Button variant="ghost" disabled={busy} onClick={() => call(threadId, false)}>
        <Phone size={18} aria-hidden="true" /> Ligar
      </Button>
      <Button variant="ghost" disabled={busy} onClick={() => call(threadId, true)}>
        <Video size={18} aria-hidden="true" /> Vídeo
      </Button>
    </>
  );
}
