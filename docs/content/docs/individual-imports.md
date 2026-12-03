---
title: "Individual imports"
weight: 3
---

Importing `@pagefind/component-ui` includes every component and all Component UI translations. When using the Component UI package, you can instead import only the components and translations your site uses, so visitors only download what your search needs.

Individual imports are ES modules, and are not supported when [loading the Component UI with a script tag](/docs/).

## Importing Components

Import [each component](/docs/components/) you use from `@pagefind/component-ui/components/`, using its element name without the `pagefind-` prefix. Importing a component defines its element:

```javascript
import "@pagefind/component-ui/components/config";
import "@pagefind/component-ui/components/input";
import "@pagefind/component-ui/components/summary";
import "@pagefind/component-ui/components/results";
import "@pagefind/component-ui/css";
```

When a component generates other components, such as the [modal's default structure](/docs/components/modal/#default-structure), import those as well.

The functions available from `@pagefind/component-ui`, such as [`configureInstance()`](/docs/search-ui-config/) and [`registerTranslations()`](/docs/custom-components/#registering-languages), are also available from `@pagefind/component-ui/core`:

```javascript
import { configureInstance } from "@pagefind/component-ui/core";

configureInstance("default", {
  baseUrl: "/",
  // ... more search options
});
```

Import these functions from `@pagefind/component-ui/core` rather than `@pagefind/component-ui`, which would also include every component and translation, and wouldn't apply to individually imported components.

## Importing Translations

Individual imports only include the English translation by default. Import any other [translation provided by Pagefind](/docs/multilingual/#language-support) from `@pagefind/component-ui/translations/`, and register it with `registerTranslations()`:

```javascript
import { registerTranslations } from "@pagefind/component-ui/core";
import fr from "@pagefind/component-ui/translations/fr";

import "@pagefind/component-ui/components/input";
import "@pagefind/component-ui/components/results";

registerTranslations("fr", fr);
```

You can also [register your own translations](/docs/custom-components/#registering-languages) for languages Pagefind doesn't provide.

### Finding Translations

To find which translation Pagefind provides for a language, for example to pick which one to load for the page language, or to generate imports for each language of a site, use `getTranslationLanguage()`. It follows the same rules the Component UI uses to pick a translation for the page language, and returns `undefined` when Pagefind doesn't provide one:

```javascript
import { getTranslationLanguage } from "@pagefind/component-ui/translations";

getTranslationLanguage("fr-CA"); // "fr"
getTranslationLanguage("zh-TW"); // "zh-tw"
getTranslationLanguage("hy"); // undefined
```
