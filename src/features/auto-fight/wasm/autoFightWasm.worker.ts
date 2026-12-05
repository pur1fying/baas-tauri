import {
  invokeContractCAbi,
  type BaasAfwWasmModule,
  type WasmRpcResult,
  type WasmWorkerRequest,
  type WasmWorkerResponse,
} from "./wasmTypes";

type LoaderState =
  | { readonly kind: "unloaded" }
  | { readonly kind: "ready"; readonly module: BaasAfwWasmModule }
  | { readonly kind: "unavailable"; readonly reason: string };

let cachedState: LoaderState = { kind: "unloaded" };
let initPromise: Promise<LoaderState> | null = null;

function resolveBasePrefix(): string {
  const base =
    typeof import.meta !== "undefined" &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === "string"
      ? import.meta.env.BASE_URL
      : "/";
  return base.endsWith("/") ? base : `${base}/`;
}

function hasWasmMagicHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x73 &&
    bytes[3] === 0x6d
  );
}

function wrapStandaloneExports(exportsObj: WebAssembly.Exports): BaasAfwWasmModule | null {
  const memory = exportsObj.memory;
  if (!(memory instanceof WebAssembly.Memory)) return null;

  const mallocFn = (exportsObj._malloc ?? exportsObj.malloc) as
    | ((size: number) => number)
    | undefined;
  const freeFn = (exportsObj._free ?? exportsObj.free) as
    | ((ptr: number) => void)
    | undefined;
  const invokeFn = (exportsObj._baas_afw_invoke ?? exportsObj.baas_afw_invoke) as
    | ((reqPtr: number, reqLen: number, outLenPtr: number) => number)
    | undefined;
  const afwFreeFn = (exportsObj._baas_afw_free ?? exportsObj.baas_afw_free) as
    | ((resPtr: number) => void)
    | undefined;

  if (!mallocFn || !freeFn || !invokeFn || !afwFreeFn) {
    return null;
  }

  const initFn = exportsObj._initialize as (() => void) | undefined;
  if (typeof initFn === "function") {
    initFn();
  }

  return {
    _malloc: (size) => mallocFn(size),
    _free: (ptr) => freeFn(ptr),
    _baas_afw_invoke: (reqPtr, reqLen, outLenPtr) => invokeFn(reqPtr, reqLen, outLenPtr),
    _baas_afw_free: (resPtr) => afwFreeFn(resPtr),
    get HEAPU8() {
      return new Uint8Array(memory.buffer);
    },
    get HEAPU32() {
      return new Uint32Array(memory.buffer);
    },
  };
}

async function loadBaasAfwModule(): Promise<LoaderState> {
  const prefix = resolveBasePrefix();
  const wasmUrl = `${prefix}wasms/baas_afw.wasm`;
  const jsUrl = `${prefix}wasms/baas_afw.js`;

  let wasmBytes: Uint8Array;
  try {
    const response = await fetch(wasmUrl, { cache: "no-cache" });
    if (!response.ok) {
      return {
        kind: "unavailable",
        reason: `baas_afw.wasm HTTP ${response.status}`,
      };
    }
    wasmBytes = new Uint8Array(await response.arrayBuffer());
    if (!hasWasmMagicHeader(wasmBytes)) {
      return {
        kind: "unavailable",
        reason: "baas_afw.wasm not installed (received non-WASM fallback response)",
      };
    }
  } catch (error) {
    return {
      kind: "unavailable",
      reason: error instanceof Error ? error.message : String(error),
    };
  }

  // First try optional Emscripten modularized JS loader (`baas_afw.js`) if present.
  try {
    const jsProbe = await fetch(jsUrl, { cache: "no-cache" });
    const contentType = (jsProbe.headers.get("Content-Type") ?? "").toLowerCase();
    if (jsProbe.ok && !contentType.includes("text/html")) {
      const dynamicImport = new Function("moduleUrl", "return import(moduleUrl);") as (
        moduleUrl: string
      ) => Promise<Record<string, unknown>>;
      const loadedJs = await dynamicImport(jsUrl);
      const factory = (loadedJs.default ?? loadedJs.createBaasAfwModule) as
        | ((opts: Record<string, unknown>) => Promise<BaasAfwWasmModule>)
        | undefined;
      if (typeof factory === "function") {
        const mod = await factory({ wasmBinary: wasmBytes });
        return { kind: "ready", module: mod };
      }
    }
  } catch {
    /* Fall through to standalone WebAssembly instantiation. */
  }

  // Fallback for standalone Emscripten `-sSTANDALONE_WASM=1` builds.
  try {
    const copyBuffer = new Uint8Array(wasmBytes.byteLength);
    copyBuffer.set(wasmBytes);
    const wasiStub = {
      proc_exit: (code: number) => {
        throw new Error(`WASM proc_exit(${code})`);
      },
      fd_close: () => 0,
      fd_seek: () => 0,
      fd_write: () => 0,
      environ_sizes_get: () => 0,
      environ_get: () => 0,
      clock_time_get: () => 0,
    };
    const instantiated = await WebAssembly.instantiate(copyBuffer, {
      wasi_snapshot_preview1: wasiStub,
      env: {
        emscripten_notify_memory_growth: () => undefined,
      },
    });
    const wrapped = wrapStandaloneExports(instantiated.instance.exports);
    if (!wrapped) {
      return {
        kind: "unavailable",
        reason: "baas_afw.wasm missing Contract C exports",
      };
    }
    return { kind: "ready", module: wrapped };
  } catch (error) {
    return {
      kind: "unavailable",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

async function ensureModuleLoaded(): Promise<LoaderState> {
  if (cachedState.kind === "ready" || cachedState.kind === "unavailable") {
    return cachedState;
  }
  if (!initPromise) {
    initPromise = loadBaasAfwModule().then((next) => {
      cachedState = next;
      initPromise = null;
      return next;
    });
  }
  return initPromise;
}

async function handleWorkerRequest(req: WasmWorkerRequest): Promise<WasmRpcResult<unknown>> {
  const loaded = await ensureModuleLoaded();
  if (loaded.kind === "unavailable") {
    return {
      status: "unavailable",
      code: "WASM_UNAVAILABLE",
      message: loaded.reason,
    };
  }
  if (loaded.kind !== "ready") {
    return {
      status: "unavailable",
      code: "WASM_UNAVAILABLE",
      message: "WASM module not initialized",
    };
  }

  try {
    const rawResponse = invokeContractCAbi(loaded.module, {
      op: req.action,
      ...req.payload,
    });
    if (
      typeof rawResponse === "object" &&
      rawResponse !== null &&
      !Array.isArray(rawResponse) &&
      (rawResponse as Record<string, unknown>).ok === false
    ) {
      const errObj = rawResponse as Record<string, unknown>;
      const nestedErr =
        typeof errObj.error === "object" &&
        errObj.error !== null &&
        !Array.isArray(errObj.error)
          ? (errObj.error as Record<string, unknown>)
          : undefined;
      const errCode =
        (nestedErr && typeof nestedErr.code === "string" && nestedErr.code) ||
        (typeof errObj.code === "string" && errObj.code) ||
        "WASM_INVOCATION_FAILED";
      const errMsg =
        (nestedErr && typeof nestedErr.message === "string" && nestedErr.message) ||
        (typeof errObj.message === "string" && errObj.message) ||
        "WASM invocation returned ok=false";
      return {
        status: "error",
        code: errCode,
        message: errMsg,
      };
    }
    return { status: "ok", data: rawResponse };
  } catch (error) {
    return {
      status: "error",
      code: "WASM_RUNTIME_EXCEPTION",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

self.addEventListener("message", (event: MessageEvent<WasmWorkerRequest>) => {
  const req = event.data;
  if (!req || typeof req.id !== "number") return;
  void handleWorkerRequest(req).then((result) => {
    const reply: WasmWorkerResponse = { id: req.id, result };
    self.postMessage(reply);
  });
});
