/// <reference lib="webworker" />

/**
 * Installs a lightweight MessageChannel/setTimeout `setImmediate` shim on the worker global
 * before JSZip's legacy `setimmediate` dependency loads. Without this, environments where
 * `self.importScripts` is absent in `{ type: 'module' }` workers cause `setimmediate` to probe
 * `self.postMessage("", "*")`, which either throws on invalid transferables or stalls tasks.
 */

interface GlobalWithImmediate {
  setImmediate?: (callback: (...args: unknown[]) => void, ...args: unknown[]) => number;
  clearImmediate?: (handle: number) => void;
}

const workerScope = globalThis as unknown as GlobalWithImmediate;

if (typeof workerScope.setImmediate !== 'function') {
  let nextHandle = 1;
  const activeTasks = new Map<number, () => void>();

  let scheduleRun: (handle: number) => void;
  if (typeof MessageChannel !== 'undefined') {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event: MessageEvent<number>) => {
      const task = activeTasks.get(event.data);
      if (task) {
        activeTasks.delete(event.data);
        task();
      }
    };
    (channel.port1 as unknown as { unref?: () => void }).unref?.();
    scheduleRun = (handle: number) => {
      channel.port2.postMessage(handle);
    };
  } else {
    scheduleRun = (handle: number) => {
      setTimeout(() => {
        const task = activeTasks.get(handle);
        if (task) {
          activeTasks.delete(handle);
          task();
        }
      }, 0);
    };
  }

  workerScope.setImmediate = (callback: (...args: unknown[]) => void, ...args: unknown[]): number => {
    const handle = nextHandle++;
    activeTasks.set(handle, () => {
      callback(...args);
    });
    scheduleRun(handle);
    return handle;
  };

  workerScope.clearImmediate = (handle: number): void => {
    activeTasks.delete(handle);
  };
}

export {};
