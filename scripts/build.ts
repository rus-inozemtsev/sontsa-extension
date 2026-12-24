/**
 * Builds the extension for Chrome and the files of the extension for Safari.
 *
 * - bundles the window and the script of the page
 * - copies the icons and the texts of the manifest
 * - writes the manifest with the version of the package
 * - packs the extension for Chrome into an archive
 *
 * @see https://bun.sh/docs/bundler
 * @see https://bun.sh/docs/bundler/html-static
 * @see https://bun.sh/docs/runtime/shell
 * @see https://developer.chrome.com/docs/extensions/reference/manifest
 * @see https://developer.chrome.com/docs/extensions/reference/api/i18n#locales
 */
import { $ } from "bun";
import { version } from "../package.json";
import manifest from "../src/manifest.json";

const { key, ...common } = manifest;
const TARGETS = {
  chrome: {
    manifest: { ...common, version, key, minimum_chrome_version: "120" },
    locales: ["en", "ru"],
  },
  safari: { manifest: { ...common, version }, locales: ["en", "be", "ru"] },
};

/** Bundles files into a directory and stops the build if it fails. */
async function bundle(options: Bun.BuildConfig) {
  const result = await Bun.build({
    ...options,
    minify: { whitespace: true, syntax: true },
  });
  if (!result.success) {
    throw new AggregateError(result.logs, "The build failed");
  }
}

await $`rm -rf dist`;
for (const [browser, target] of Object.entries(TARGETS)) {
  const outdir = `dist/${browser}`;
  await bundle({ entrypoints: ["src/popup.html"], outdir });
  await bundle({ entrypoints: ["src/page.ts"], outdir, format: "iife" });
  await $`cp -R icons ${outdir}/icons && rm ${outdir}/icons/icon.svg`;
  for (const locale of target.locales) {
    const messages = Bun.file(`src/locales/${locale}.json`);
    await Bun.write(`${outdir}/_locales/${locale}/messages.json`, messages);
  }
  await Bun.write(
    `${outdir}/manifest.json`,
    JSON.stringify(target.manifest, null, 2),
  );
}
const archive = `../sontsa-extension-chrome-${version}.zip`;
await $`cd dist/chrome && zip -qr -X ${archive} .`;
