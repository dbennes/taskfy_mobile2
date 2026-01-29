import { NativeEventEmitter, NativeModules } from "react-native";

const { SeuicRfid } = NativeModules;

if (!SeuicRfid) {
  console.warn("[SeuicRfid] Módulo nativo não encontrado. Rode: npx expo run:android");
}

const emitter = new NativeEventEmitter(SeuicRfid);

export const start = () => SeuicRfid?.start?.();
export const stop  = () => SeuicRfid?.stop?.();

export function onTag(cb: (e:{epc:string; ts:number; action:string}) => void) {
  const sub = emitter.addListener("onTag", cb);
  return () => sub.remove();
}

export function onScan(cb: (e:{state:"start"; ts:number; action:string}) => void) {
  const sub = emitter.addListener("onScan", cb);
  return () => sub.remove();
}
