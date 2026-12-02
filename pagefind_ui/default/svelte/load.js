export async function loadPagefind(base_path) {
  try {
    return await import(`${base_path}pagefind.js`);
  } catch (e) {
    console.error(e);
    console.error(
      [
        `Pagefind couldn't be loaded from ${base_path}pagefind.js`,
        `You can configure this by passing a bundlePath option to PagefindUI`,
      ].join("\n")
    );
    // Important: Check that the element is indeed a <script> node, to avoid a DOM clobbering vulnerability
    if (
      document?.currentScript &&
      document.currentScript.tagName.toUpperCase() === "SCRIPT"
    ) {
      console.error(
        `[DEBUG: Loaded from ${
          document.currentScript.src ?? "bad script location"
        }]`
      );
    } else {
      console.error("no known script location");
    }
  }
}
