interface NavigatorUAData {
  platform?: string;
}

export interface KeyBinding {
  mod: boolean;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  key: string;
}

let _isMac: boolean | null = null;

export function detectMac(): boolean {
  if (_isMac !== null) return _isMac;
  try {
    const uaData = (
      navigator as Navigator & { userAgentData?: NavigatorUAData }
    ).userAgentData;
    if (uaData?.platform) {
      _isMac = uaData.platform.toLowerCase().includes("mac");
      return _isMac;
    }
  } catch {
    // Fall back to userAgent check
  }
  _isMac = /mac/i.test(navigator.userAgent);
  return _isMac;
}

export function parseKeyBinding(bindingStr: string): KeyBinding {
  const parts = bindingStr.toLowerCase().split("+");
  const binding: KeyBinding = {
    mod: false,
    ctrl: false,
    shift: false,
    alt: false,
    meta: false,
    key: "",
  };

  for (const part of parts) {
    switch (part) {
      case "mod":
        binding.mod = true;
        break;
      case "ctrl":
        binding.ctrl = true;
        break;
      case "shift":
        binding.shift = true;
        break;
      case "alt":
        binding.alt = true;
        break;
      case "meta":
      case "cmd":
      case "command":
        binding.meta = true;
        break;
      default:
        binding.key = part;
    }
  }

  return binding;
}

/**
 * Layouts for non-Latin scripts report their own character, e.g. `л` for the K key with a Russian
 * layout, so the physical key is used for these. Latin layouts that move letters, such as Dvorak,
 * are matched by character only. With Alt the key types text, so there is no fallback.
 */
function keyMatches(key: string, event: KeyboardEvent): boolean {
  if (event.key.toLowerCase() === key) return true;

  const isNonLatin = event.key.length === 1 && event.key.charCodeAt(0) > 127;
  return (
    isNonLatin &&
    !event.altKey &&
    /^[a-z]$/.test(key) &&
    event.code === `Key${key.toUpperCase()}`
  );
}

export function keyBindingMatches(
  binding: KeyBinding,
  event: KeyboardEvent,
): boolean {
  const isMac = detectMac();

  // mod is platform-aware: ctrl on Windows/Linux, cmd on Mac
  const modCtrl = binding.mod ? !isMac : binding.ctrl;
  const modMeta = binding.mod ? isMac : binding.meta;

  const ctrlMatch = modCtrl ? event.ctrlKey : !event.ctrlKey;
  const metaMatch = modMeta ? event.metaKey : !event.metaKey;
  const shiftMatch = binding.shift ? event.shiftKey : !event.shiftKey;
  const altMatch = binding.alt ? event.altKey : !event.altKey;

  return (
    keyMatches(binding.key, event) &&
    ctrlMatch &&
    metaMatch &&
    shiftMatch &&
    altMatch
  );
}

export function getShortcutDisplay(
  binding: KeyBinding,
  translate: (key: string) => string | undefined,
): {
  keys: string[];
  aria: string;
} {
  const isMac = detectMac();
  const keys: string[] = [];
  const ariaParts: string[] = [];

  if (binding.mod) {
    keys.push(isMac ? "⌘" : translate("keyboard_key_ctrl") || "Ctrl");
    ariaParts.push(isMac ? "Meta" : "Control");
  }
  if (binding.meta) {
    keys.push(isMac ? "⌘" : translate("keyboard_key_win") || "Win");
    ariaParts.push("Meta");
  }
  if (binding.ctrl) {
    keys.push(translate("keyboard_key_ctrl") || "Ctrl");
    ariaParts.push("Control");
  }
  if (binding.shift) {
    keys.push(translate("keyboard_key_shift") || "Shift");
    ariaParts.push("Shift");
  }
  if (binding.alt) {
    keys.push(translate("keyboard_key_alt") || "Alt");
    ariaParts.push("Alt");
  }

  keys.push(binding.key.toUpperCase());
  ariaParts.push(binding.key);

  return { keys, aria: ariaParts.join("+") };
}
