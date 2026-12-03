import esbuild from "esbuild";
import path from "path";
import ImportGlobPlugin from "esbuild-plugin-import-glob";
import fs from "fs";

import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { version } = require("./package.json");

// Relative imports with any folders and no file extension.
const relativeImportFilter = /^\.\.?\/(.*\/)?[^./]+$/;

// Keep relative imports external with the `.mjs` extension instead of copying
// them into the bundle so all components import the same module.
const externalRelativeImportsPlugin = {
  name: "external-relative-imports",
  setup(build) {
    build.onResolve({ filter: relativeImportFilter }, (args) => ({
      path: `${args.path}.mjs`,
      external: true,
    }));
  },
};

const serve = async () => {
  const esbuildOptions = {
    outdir: path.join(__dirname, "_dev_files/pagefind"),
    entryPoints: [path.join(__dirname, "component-ui.ts")],
    plugins: [ImportGlobPlugin.default()],
    bundle: true,
  };

  fs.mkdirSync(path.join(__dirname, "_dev_files/pagefind"), {
    recursive: true,
  });

  const cssLink = path.join(__dirname, "_dev_files/pagefind/component-ui.css");
  try {
    fs.rmSync(cssLink);
  } catch (e) {}
  fs.symlinkSync(
    path.join(__dirname, "css/pagefind-component-ui.css"),
    cssLink,
  );

  const context = await esbuild.context(esbuildOptions);
  const server = await context.serve({
    servedir: path.join(__dirname, "_dev_files"),
  });
  console.log(`Serving Component UI on http://localhost:${server.port}`);
};

const build = async () => {
  const commonOpts = {
    write: true,
    plugins: [ImportGlobPlugin.default()],
    loader: {},
    define: {},
    bundle: true,
  };

  const esbuildVendorOptions = {
    ...commonOpts,
    outdir: path.join(__dirname, `../../pagefind/vendor/`),
    entryPoints: [path.join(__dirname, "component-ui.ts")],
    entryNames: `pagefind_component_ui.${version}`,
    minify: true,
  };
  const compiledVendor = await esbuild.build(esbuildVendorOptions);
  console.log("Vendor Build:", compiledVendor);

  // CJS "main" build (includes all components)
  const esbuildCjsOptions = {
    ...commonOpts,
    entryPoints: [path.join(__dirname, "component-ui.ts")],
    outdir: path.join(__dirname, `npm_dist/cjs/`),
    outExtension: { ".js": ".cjs" },
    format: "cjs",
    platform: "neutral",
  };
  const compiledCJS = await esbuild.build(esbuildCjsOptions);
  console.log("CJS Build:", compiledCJS);

  // ESM Module Build (includes all components)
  const esbuildModuleOptions = {
    ...commonOpts,
    entryPoints: [path.join(__dirname, "component-ui.ts")],
    outdir: path.join(__dirname, `npm_dist/mjs/`),
    outExtension: { ".js": ".mjs" },
    format: "esm",
    platform: "neutral",
  };
  const compiledMJS = await esbuild.build(esbuildModuleOptions);
  console.log("ESM Build:", compiledMJS);

  const translationsDir = path.join(__dirname, "../translations");

  // Unbundled ESM build so consumers only bundle the components they import.
  const esbuildUnbundledOptions = {
    write: true,
    bundle: true,
    entryPoints: [
      "component-ui-core.ts",
      "component-ui-translations.ts",
      "components/*.ts",
      "core/*.ts",
    ],
    absWorkingDir: __dirname,
    outbase: __dirname,
    outdir: path.join(__dirname, `npm_dist/modules/`),
    outExtension: { ".js": ".mjs" },
    format: "esm",
    platform: "neutral",
    packages: "external",
    define: {
      PAGEFIND_TRANSLATION_LANGUAGES: JSON.stringify(
        fs
          .readdirSync(translationsDir)
          .filter((file) => file.endsWith(".json"))
          .map((file) => path.basename(file, ".json")),
      ),
    },
    plugins: [externalRelativeImportsPlugin],
  };
  const compiledUnbundled = await esbuild.build(esbuildUnbundledOptions);
  console.log("Unbundled ESM Build:", compiledUnbundled);

  // Copy translations so each language can be imported individually.
  fs.cpSync(translationsDir, path.join(__dirname, "npm_dist/translations"), {
    recursive: true,
  });

  fs.copyFileSync(
    path.join(__dirname, "css/pagefind-component-ui.css"),
    path.join(
      __dirname,
      `../../pagefind/vendor/pagefind_component_ui.${version}.css`,
    ),
  );
};

if (process.env.PAGEFIND_DEV) {
  serve();
} else {
  build();
}
