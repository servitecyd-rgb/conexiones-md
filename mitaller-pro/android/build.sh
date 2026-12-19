#!/bin/sh
# Genera la APK de Mi Taller firmada: android/out/mitaller.apk
# Necesita un JDK (8 o más nuevo) y el SDK de Android con "build-tools" (35 o parecido) y "platforms;android-34".
#   Instalar lo que falta:  sdkmanager "build-tools;35.0.0" "platforms;android-34"
# La llave va en android/llave/ (mitaller.keystore + clave.txt) y NUNCA se sube a git.
set -e
cd "$(dirname "$0")"
SDK=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
for d in "$SDK" /opt/android-sdk "$HOME/Android/Sdk" "$HOME/Library/Android/sdk" /usr/lib/android-sdk; do
  [ -n "$d" ] && [ -d "$d/build-tools" ] && SDK=$d && break
done
[ -d "$SDK/build-tools" ] || { echo "No encuentro el SDK de Android. Pon su carpeta en ANDROID_HOME."; exit 1; }
BT=$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)
JAR=$(ls "$SDK"/platforms/android-34/android.jar 2>/dev/null || ls "$SDK"/platforms/android-*/android.jar | sort -V | tail -1)
[ -f llave/mitaller.keystore ] && [ -f llave/clave.txt ] || { echo "Falta la llave: android/llave/mitaller.keystore y clave.txt (ver llave/LEEME.txt)"; exit 1; }

rm -rf out && mkdir -p out/classes out/dex out/assets
cp -r ../app/index.html ../app/css ../app/js ../app/fonts ../app/icons out/assets/
javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -d out/classes src/com/conexionesmd/mitaller/*.java > out/javac.log 2>&1 || { cat out/javac.log; exit 1; }
"$BT/d8" --min-api 24 --lib "$JAR" --output out/dex $(find out/classes -name '*.class')
"$BT/aapt" package -f -0 arsc -M AndroidManifest.xml -S res -A out/assets -I "$JAR" -F out/base.apk
(cd out/dex && "$BT/aapt" add ../base.apk classes.dex >/dev/null)
"$BT/zipalign" -f -p 4 out/base.apk out/aligned.apk
"$BT/apksigner" sign --ks llave/mitaller.keystore --ks-key-alias mitaller --ks-pass file:llave/clave.txt --out out/mitaller.apk out/aligned.apk
"$BT/apksigner" verify --print-certs out/mitaller.apk | grep -E "DN|SHA-256"
echo "Listo: android/out/mitaller.apk"
