# EF-404｜模式、路径与练习 UI

Scope: the current EF-404 text and both AC designs. Implemented as a repository-native, fictional-data-only preview at the unlinked `/demo?preview=ef404` entry. No API, storage, identity changes, model calls or changes to the normal chat or questionnaire. The default behavior of `/demo` is unchanged. Only a DEV web build on the exact opt-in URL displays EF-404. Production, native and regular DEV `/demo` do not expose it. Do not enter personal data in this fictional preview.

## Private preview build and browser check

```sh
pnpm install --frozen-lockfile
EXPO_PUBLIC_APP_ENV=DEV pnpm --dir client exec expo export --platform web --output-dir dist-ef404
PREVIEW_STATIC_DIR="$PWD/client/dist-ef404" PREVIEW_URL='http://localhost:8080/demo?preview=ef404' node scripts/qa/mode-ui-preview/browser.cjs
```

The test uses an installed Playwright and Chromium. Set `PREVIEW_PLAYWRIGHT` to the local Playwright package path and `PREVIEW_CHROMIUM` to a specific browser binary if necessary. Set `PREVIEW_SCREENSHOTS` to save the five acceptance states.

- Enter through 我的 → 我的模式. The preview-only status switcher covers guest, signed-in empty, and a mode with no associated paths without accessing an account.
- Rename updates list and detail while preserving the dated path; blank and canceled edits do not save.
- Start opens today's practice and sets 练习中. Pause preserves history. While practicing, 记录今天 allows a later day's entry.
- Blank, back and 先不记 create no record. Saving adds a dated 练习记录 in the same mode, preserving 聊天整理; mode B never sees mode A's practice.
- The success design keeps 我的练习 above the paths rather than hiding it after save, as required by AC 4. The green success message is above the saved timeline. All state resets on reload.

Release only through the existing DEV pipeline after product confirmation. Never publish this preview to production.
