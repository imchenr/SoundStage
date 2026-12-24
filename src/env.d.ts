import type { NativeBridge } from "../shared/types";
declare global {
  interface Window {
    soundstage?: NativeBridge;
  }
}
