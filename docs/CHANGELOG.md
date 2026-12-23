# Changelog — Sapphire (Android-only)

Нумерація: `мажор.мінор.збірка` (versionName), versionCode = третій компонент.
Кожен реліз = один коміт з цією версією у повідомленні.

## 4.12.432
- **Merge `origin/fix/ui-bugs`** (`--no-ff`):
  - 3 теми: `day` / `night` / **`blackout` (flat, для OLED — пікселі виключені)**.
  - Неоморфізм через `surface()` (15 ролей) + `neuScale` + `useAdaptive.insetTop` (safe-area).
  - T3: inset-top для Library/Dictionary/Training/Screen; T45: ModalSheet (native RNModal + allowNested).
  - Rename `metal()` → `surface()` по всьому коду (відхилений metal-текстурований стиль зійшов).
- **Android-only**: прибрано `ios`/`web` блоки з `app.config.js`; видалено `public/index.html` (web entry).
- **Краш імпорту EPUB** (`Maximum stack size exceeded`): `epubParser.ts` тепер передає `ArrayBuffer` в `JSZip.loadAsync` без `btoa`/spread (було ломано на книгах >~150KB).
- `package.json`: без web/ios scripts, без `react-native-web`/`react-dom`. metro-алиаси збережені (нативна безпека).

### Шляхи (для орієнтації)
- `master` = 2 теми (day/night) + старий `metal()` API.
- `origin/fix/ui-bugs` = 3 теми (day/night/blackout flat) + `surface()` + T3/T45. **Це й було злито в master.**

## Історія до 4.12.432 (стисло)
- RTF import, реальні AdMob ID, lean low-RAM build scripts (35b7180).
- Виправлено regex у LibraryScreen txt parser (0980c0c).