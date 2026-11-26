/* eslint-disable no-undef */
/**
 * Off-main-thread C++ ZXing WebAssembly QR Code Decoder Worker.
 * Runs at full camera framerate without blocking UI/video rendering, and handles
 * blurry, angled, glare-lit, inverted, and dense QR codes much faster than jsQR.
 */

let zxingReady = false;
let zxingFailed = false;
let initPromise = null;

function ensureInitialized() {
  if (zxingReady) return Promise.resolve(true);
  if (zxingFailed) return Promise.resolve(false);
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      importScripts("/wasm/zxing-reader.js");
      if (
        typeof self.ZXingWASM === "undefined" ||
        typeof self.ZXingWASM.prepareZXingModule !== "function" ||
        typeof self.ZXingWASM.readBarcodes !== "function"
      ) {
        throw new Error("ZXingWASM reader exports unavailable");
      }

      await self.ZXingWASM.prepareZXingModule({
        overrides: {
          locateFile: (filePath) => {
            if (typeof filePath === "string" && filePath.endsWith(".wasm")) {
              return "/wasm/zxing_reader.wasm";
            }
            return filePath;
          },
        },
        fireImmediately: true,
      });

      zxingReady = true;
      self.postMessage({ type: "ready" });
      return true;
    } catch (err) {
      zxingFailed = true;
      self.postMessage({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to initialize ZXing WASM",
      });
      return false;
    }
  })();

  return initPromise;
}

// Pre-warm WASM immediately as soon as the worker spawns
ensureInitialized();

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || msg.type !== "decode") return;

  const { id, buffer, width, height, tryHarder } = msg;

  const ok = await ensureInitialized();
  if (!ok) {
    self.postMessage({ type: "result", id, text: null, failed: true });
    return;
  }

  try {
    const rgba = new Uint8ClampedArray(buffer);
    const imageData = new ImageData(rgba, width, height);
    const results = await self.ZXingWASM.readBarcodes(imageData, {
      formats: ["QRCode"],
      tryHarder: Boolean(tryHarder),
      tryRotate: true,
      tryInvert: true,
      tryDownscale: true,
      downscaleThreshold: 420,
      downscaleFactor: 2,
      maxNumberOfSymbols: 1,
    });

    let decodedText = null;
    if (Array.isArray(results) && results.length > 0) {
      for (const item of results) {
        if (item && typeof item.text === "string" && item.text.trim()) {
          decodedText = item.text.trim();
          break;
        }
      }
    }

    self.postMessage({ type: "result", id, text: decodedText });
  } catch {
    self.postMessage({ type: "result", id, text: null });
  }
};
