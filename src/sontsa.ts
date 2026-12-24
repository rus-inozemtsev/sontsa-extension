/**
 * @see https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging
 * @see https://developer.apple.com/documentation/safariservices/messaging-between-the-app-and-javascript-in-a-safari-web-extension
 * @see https://developer.mozilla.org/en-US/docs/Web/API/FileReader/readAsDataURL
 */
import { api } from "./browser";

/** Name of the app in the browser. */
const APP = "dev.sontsa.desktop";

/** Number of bytes of a picture in one message. */
const PART_SIZE = 8 * 1024 * 1024;

/** Error with a code of the app, or with the code of a missing app. */
export class SontsaError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/**
 * Sends a request to the app.
 *
 * - throws the code of the error from the app
 * - throws "not_installed" if the browser does not find the app
 */
async function ask(request: Record<string, unknown>) {
  let answer: { Ok?: unknown; Err?: string } | undefined;
  try {
    answer = await api.runtime.sendNativeMessage(APP, request);
  } catch (error) {
    console.error(error);
    const isMissing = /not found|forbidden/i.test(String(error));
    throw new SontsaError(isMissing ? "not_installed" : "failed");
  }
  if (answer?.Ok === undefined) {
    throw new SontsaError(answer?.Err ?? "failed");
  }
}

/** Encodes a part of a file as Base64. */
function encode(part: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(part);
  });
}

/** Passes a picture to the app in parts and returns its identifier. */
async function send(picture: Blob): Promise<string> {
  const id = crypto.randomUUID();
  for (let offset = 0; offset < picture.size; offset += PART_SIZE) {
    const data = await encode(picture.slice(offset, offset + PART_SIZE));
    await ask({ type: "add", id, offset, data });
  }
  return id;
}

/** Opens a picture in the app. */
export async function openPicture(picture: Blob) {
  await ask({ type: "open", id: await send(picture) });
}

/** Saves a picture to the downloads folder. Only the extension for Safari can do it. */
export async function savePicture(picture: Blob, name: string) {
  await ask({ type: "save", id: await send(picture), name });
}
