// Builds the detailed people off the main thread, so the scene keeps running.

import { buildPart } from "./parts";

const scope = self as unknown as { onmessage: (e: MessageEvent<string>) => void; postMessage: (m: unknown, transfer: Transferable[]) => void };

scope.onmessage = ({ data: name }) => {
  const part = buildPart(name);
  scope.postMessage({ name, part }, [part.index.buffer, ...Object.values(part.attributes).map((a) => a.array.buffer)]);
};
