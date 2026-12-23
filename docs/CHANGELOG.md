# Changelog — Sapphire (Android-only)

Нумерація: `мажор.мінор.збірка` (versionName), versionCode = третій компонент.
Кожен реліз = один коміт з цією версією у повідомленні.

## 4.12.402
> Версія виводиться з гіту (не навмання): versionCode = кількість комітів HEAD (`git rev-list --count HEAD` = 402), versionName = `4.12.<commitCount>` (4.12 — схема користувача, build = реальний commit count). Release-коміт тегується як `v4.12.402`. (Попереднє 4.12.432 було навмання — замінено на реальний commit count.)
- **Merge `origin/fix/ui-bugs`** (`--no-ff`):
  - 3 теми: `day` / `night` / **`blackout` (flat, для OLED — пікселі виключені)**.
  - Неоморфізм через `surface()` (15 ролей) + `neuScale` + `useAdaptive.insetTop` (safe-area).
  - T3: inset-top для Library/Dictionary/Training/Screen; T45: ModalSheet (native RNModal + allowNested).
  - Rename `metal()` → `surface()` по всьому коду (відхилений metal-текстурований стиль зійшов).
- **Android-only**: прибрано `ios`/`web` блоки з `app.config.js`; видалено `public/index.html` (web entry).
- **Web CODE removal**: прибрано веб-гілки — TTS (`speechSynthesis`), `donate` (`window.open`), `ModalSheet` web-overlay, `Marquee` DOM keyframes, `AppSettingsModal` Blob-backup, `LibraryScreen` import/ads, `DictionaryScreen` export/import. Нативні гілки лишилися. Завершено лише guarded-dead-on-native / internal: `theme/neu.ts` shadow-умови та web-модулі `AdBanner.tsx`/`monetization.ts` (dead on native via `.native`).
- **Краш імпорту EPUB** (`Maximum stack size exceeded`): `epubParser.ts` тепер передає `ArrayBuffer` в `JSZip.loadAsync` без `btoa`/spread (було ломано на книгах >~150KB).
- `package.json`: без web/ios scripts, без `react-native-web`/`react-dom`. metro-алиаси збережені (нативна безпека).

### Шляхи (для орієнтації)
- `master` = 2 теми (day/night) + старий `metal()` API.
- `origin/fix/ui-bugs` = 3 теми (day/night/blackout flat) + `surface()` + T3/T45. **Це й було злито в master.**

## Історія до 4.12.432 (стисло)
- RTF import, реальні AdMob ID, lean low-RAM build scripts (35b7180).
- Виправлено regex у LibraryScreen txt parser (0980c0c).