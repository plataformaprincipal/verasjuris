import { api, isApiFailure } from "./integration-hub";

export type PushState = "unsupported" | "install" | "blocked" | "off" | "on";
const supported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** No iPhone e no iPad o aviso só existe com o site instalado na tela de início. */
function needsInstall(): boolean {
  const apple =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return apple && !window.matchMedia("(display-mode: standalone)").matches;
}

export async function pushState(): Promise<PushState> {
  if (needsInstall()) return "install";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ? "on" : "off";
}

const bytes = (base64url: string) =>
  Uint8Array.from(
    atob(base64url.replace(/-/g, "+").replace(/_/g, "/")),
    (char) => char.codePointAt(0)!,
  );

export async function turnPushOn(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== "granted") return "blocked";
  const res = await api<{ key: string | null }>("/push/key");
  if (isApiFailure(res) || !res.key) return "off";
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes(res.key),
  });
  const { endpoint, keys } = subscription.toJSON();
  const saved = await api("/push", "POST", { endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
  if (isApiFailure(saved)) {
    await subscription.unsubscribe();
    return "off";
  }
  return "on";
}

export async function turnPushOff(): Promise<PushState> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    await api("/push/off", "POST", { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  }
  return "off";
}
