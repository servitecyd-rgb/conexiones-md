#!/bin/sh
# Genera la APK. Necesita: aapt zipalign apksigner dalvik-exchange android-sdk-platform-23 y un JDK.
set -e
cd "$(dirname "$0")"
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf out && mkdir -p out/classes out/assets
cp -r ../app/index.html ../app/css ../app/js ../app/fonts ../app/icons out/assets/
javac -nowarn -source 8 -target 8 -bootclasspath $JAR -d out/classes src/com/conexionesmd/taller/*.java > out/javac.log 2>&1 || { cat out/javac.log; exit 1; }
dalvik-exchange --dex --min-sdk-version=24 --output=out/classes.dex out/classes
aapt package -f -0 arsc -M AndroidManifest.xml -S res -A out/assets -I $JAR -F out/base.apk
(cd out && aapt add base.apk classes.dex >/dev/null)
zipalign -f -p 4 out/base.apk out/aligned.apk
apksigner sign --ks llave/taller.keystore --ks-pass file:llave/clave.txt --out out/taller.apk out/aligned.apk
apksigner verify --print-certs out/taller.apk | head -2
