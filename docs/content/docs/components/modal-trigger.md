---
title: "<pagefind-modal-trigger>"
nav_title: "<pagefind-modal-trigger>"
nav_section: Components
weight: 60
---

A button that opens the associated modal.

<div class="demo-box demo-box-attached">
<pagefind-modal-trigger instance="trigger-demo"></pagefind-modal-trigger>
<pagefind-modal instance="trigger-demo"></pagefind-modal>
</div>

```html
<pagefind-modal-trigger></pagefind-modal-trigger>
<pagefind-modal></pagefind-modal>
```

## Attributes

| Attribute | Type | Default | Description |
|-----------|------|---------|-------------|
| `placeholder` | string | Language dependent | Text shown on the trigger button |
| `shortcut` | string | `"mod+k"` | Keyboard shortcut to open modal |
| `hide-shortcut` | boolean | `false` | Hide the keyboard shortcut display |
| `compact` | boolean | `false` | Show only the search icon, no text |
| `instance` | string | `"default"` | Connect to a specific Pagefind instance |

## Custom Content

Any content placed inside the trigger replaces the default icon and text. The button itself, the keyboard shortcut, and the accessibility attributes are still handled by the component:

```html
<pagefind-modal-trigger>
  <svg aria-hidden="true"><!-- Your icon --></svg>
  <span>Find a page</span>
</pagefind-modal-trigger>
<pagefind-modal></pagefind-modal>
```

<div class="demo-box">
<pagefind-modal-trigger instance="trigger-demo-content"><span>Find a page</span></pagefind-modal-trigger>
<pagefind-modal instance="trigger-demo-content"></pagefind-modal>
</div>

Your content is rendered inside a `<button>`, so it should not contain links, buttons, or other interactive elements. Add `hide-shortcut` to remove the keyboard shortcut display as well.

If your content has no text, such as a lone icon, the button is labelled for screen readers with the `placeholder` attribute, or its translated default.

## Keyboard Shortcut

By default, the trigger listens for `Cmd+K` (Mac) or `Ctrl+K` (Windows/Linux) to open the modal. The keyboard listener is attached at the document level, so the shortcut works from anywhere on the page.

### Customizing the Shortcut

You can customize the keyboard shortcut using the `shortcut` attribute:

```html
<!-- Single key (no modifier) -->
<pagefind-modal-trigger shortcut="/"></pagefind-modal-trigger>
<pagefind-modal></pagefind-modal>

<!-- With modifier -->
<pagefind-modal-trigger shortcut="mod+p"></pagefind-modal-trigger>
<pagefind-modal></pagefind-modal>
```

Example with `/` key:

<div class="demo-box">
<pagefind-modal-trigger shortcut="/" instance="trigger-demo-slash"></pagefind-modal-trigger>
<pagefind-modal instance="trigger-demo-slash"></pagefind-modal>
</div>

Supported syntax:

- **Platform modifier:** `mod` (Ctrl on Windows/Linux, Cmd on Mac)
- **Explicit modifiers:** `ctrl`, `shift`, `alt`, `cmd`/`meta`
- **Keys:** Any single character (e.g. `k`, `/`) or key name
- **Case-insensitive:** Keys are normalized to lowercase

The shortcut display auto-detects the platform to show the correct modifier key (⌘ on Mac, Ctrl on other platforms), and is automatically hidden on touch-only devices.
