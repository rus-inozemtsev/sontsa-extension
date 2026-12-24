#!/usr/bin/env bun
/**
 * Stands in for the Sontsa app in the tests. It joins the parts of a picture in the folder of the test.
 *
 * @see https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging#native-messaging-host-protocol
 * @see https://bun.sh/docs/runtime/file-io
 */
import { appendFile, rename, stat } from "node:fs/promises";
import { join } from "node:path";

const directory = process.env.SONTSA_TEST_DIR ?? ".";

const reader = Bun.stdin.stream().getReader();
let input = Buffer.alloc(0);
while (input.length < 4 || input.length < 4 + input.readUInt32LE(0)) {
  const { value, done } = await reader.read();
  if (done) {
    process.exit(1);
  }
  input = Buffer.concat([input, value]);
}
const request = JSON.parse(input.subarray(4).toString());
const file = join(directory, `${request.id}.part`);
let answer: Record<string, string> = { Ok: "done" };
if (request.type === "add") {
  const size = await stat(file).then(
    (info) => info.size,
    () => 0,
  );
  if (size === request.offset) {
    await appendFile(file, Buffer.from(request.data, "base64"));
  } else {
    answer = { Err: "failed" };
  }
} else {
  await rename(file, join(directory, "opened.png"));
}
const output = Buffer.from(JSON.stringify(answer));
const size = Buffer.alloc(4);
size.writeUInt32LE(output.length);
await Bun.write(Bun.stdout, Buffer.concat([size, output]));
process.exit(0);
