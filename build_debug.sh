#!/usr/bin/env bash
# build_debug.sh — DEV-билд (debug APK) ШАГ ЗА ШАГОМ, последовательно.
# Назначение: не устраивать одновременный билд всех ядер/ABI (это съедало RAM на 16GB).
# Порядок шагов:
#   1) prebuild (синхронизация android/ из app.config.js) — пропускается если android/ есть и без --clean
#   2) ./gradlew assembleDebug  (arm64-v8a, parallel=false, workers<=2 — см. gradle.properties)
#   3) очистка «демонов» (clean_workspace.sh) — убивает утекшие процессы + кэш Metro
# Использование:
#   bash build_debug.sh            # инкрементальный билд (быстро, если что-то менялось)
#   bash build_debug.sh --clean    # полный clean-билд (медленно, но с нуля)
set -euo pipefail

PROJECT="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT"

export JAVA_HOME="${JAVA_HOME:-C:/Users/40203/tools/jdk17/jdk-17.0.20.1+1}"
export ANDROID_HOME="${ANDROID_HOME:-C:/Users/40203/android}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"

CLEAN=0
[[ "${1:-}" == "--clean" ]] && CLEAN=1

echo "====================================================="
echo " Шаг 0/3: окружение"
echo "  JAVA_HOME=$JAVA_HOME"
echo "  ANDROID_HOME=$ANDROID_HOME"
echo "  ABI: $(grep -E '^reactNativeArchitectures=' android/gradle.properties | cut -d= -f2)"
echo "  parallel: $(grep -E '^org.gradle.parallel=' android/gradle.properties | cut -d= -f2), workers: $(grep -E '^org.gradle.workers.max=' android/gradle.properties | cut -d= -f2)"
echo "====================================================="

echo ""
echo " Шаг 1/3: prebuild (синхронизация android/ из app.config.js)"
if [[ "$CLEAN" == "1" ]]; then
  npx expo prebuild --clean --platform android --no-install
else
  npx expo prebuild --platform android --no-install
fi

GRADLE_FLAGS=(-Dorg.gradle.parallel=false -Dorg.gradle.workers.max=1 -PreactNativeArchitectures=arm64-v8a "-Dorg.gradle.jvmargs=-Xmx1536m -XX:MaxMetaspaceSize=256m")
echo ""
echo " Шаг 2/3: ./gradlew assembleDebug (arm64-v8a, seq, 1 worker, 1536m heap)"
if [[ "$CLEAN" == "1" ]]; then
  ( cd android && ./gradlew clean assembleDebug --console=plain "${GRADLE_FLAGS[@]}" )
else
  ( cd android && ./gradlew assembleDebug --console=plain "${GRADLE_FLAGS[@]}" )
fi

echo ""
echo " Шаг 3/3: очистка «демонов» после билда"
bash "$PROJECT/clean_workspace.sh" || echo "clean_workspace.sh завершился с предупреждением (не критично)"

echo ""
echo "=== Готово. APK: ==="
ls -la "$PROJECT/android/app/build/outputs/apk/debug/"*.apk 2>/dev/null || echo "APK не найден (проверь лог)"