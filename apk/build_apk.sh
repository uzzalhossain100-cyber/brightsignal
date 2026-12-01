#!/usr/bin/env bash
# ============================================================================
# BrightSignal APK builder (WebView wrapper around index.html)
# ----------------------------------------------------------------------------
# Usage:  ./build_apk.sh [versionCode] [versionName]
# Needs:  aapt, smali.jar, zipalign, apksigner, keytool, java
# Output: brightsignal.apk  (same folder as this script)
# ============================================================================
set -euo pipefail

BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"   # repo root (index.html)
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"          # apk/ folder
BUILD="/tmp/bs_apk_build"

VCODE="${1:-30}"
VNAME="${2:-3.0.0}"
APK="$HERE/brightsignal.apk"

echo "==> Building BrightSignal APK v$VNAME ($VCODE)"
rm -rf "$BUILD"
mkdir -p "$BUILD/res/drawable" "$BUILD/assets" "$BUILD/smali/com/mt5smart/signalai"

cp "$BASE_DIR/index.html" "$BUILD/assets/index.html"

# ---- launcher icon: real BS icon from the repo, scaled to 192x192 ----------
python3 - "$BASE_DIR/icon-512.png" "$BUILD/res/drawable/ic_launcher.png" << 'PY'
import struct, sys, zlib
src, dst = sys.argv[1], sys.argv[2]

def read_png(path):
    d = open(path, "rb").read()
    assert d[:8] == b"\x89PNG\r\n\x1a\n"
    i, w, h, bd, ct, chunks = 8, 0, 0, 8, 6, b""
    while i < len(d):
        ln = struct.unpack(">I", d[i:i+4])[0]
        tag = d[i+4:i+8]
        data = d[i+8:i+8+ln]
        if tag == b"IHDR":
            w, h, bd, ct = struct.unpack(">IIBB", data[:10])
        elif tag == b"IDAT":
            chunks += data
        i += 12 + ln
    return w, h, bd, ct, zlib.decompress(chunks)

def paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    return a if pa <= pb and pa <= pc else (b if pb <= pc else c)

def unfilter(raw, w, h, bpp):
    stride = w * bpp
    out = bytearray()
    prev = bytearray(stride)
    pos = 0
    for _ in range(h):
        f = raw[pos]; pos += 1
        line = bytearray(raw[pos:pos+stride]); pos += stride
        if f == 1:
            for x in range(bpp, stride): line[x] = (line[x] + line[x-bpp]) & 255
        elif f == 2:
            for x in range(stride): line[x] = (line[x] + prev[x]) & 255
        elif f == 3:
            for x in range(stride):
                left = line[x-bpp] if x >= bpp else 0
                line[x] = (line[x] + ((left + prev[x]) >> 1)) & 255
        elif f == 4:
            for x in range(stride):
                left = line[x-bpp] if x >= bpp else 0
                ul = prev[x-bpp] if x >= bpp else 0
                line[x] = (line[x] + paeth(left, prev[x], ul)) & 255
        out += line
        prev = line
    return out

def resize_nearest(px, sw, sh, dw, dh, bpp):
    out = bytearray()
    for y in range(dh):
        sy = min(sh - 1, y * sh // dh)
        for x in range(dw):
            sx = min(sw - 1, x * sw // dw)
            o = (sy * sw + sx) * bpp
            out += px[o:o+bpp]
    return out

def box_resize(px, sw, sh, dw, dh, bpp):
    """Two-pass averaging — smooth result, no extra deps."""
    # horizontal
    tmp = bytearray(dw * sh * bpp)
    for y in range(sh):
        for x in range(dw):
            x0 = x * sw // dw; x1 = max(x0 + 1, (x + 1) * sw // dw)
            for c in range(bpp):
                s = 0; n = 0
                for xx in range(x0, x1):
                    s += px[(y * sw + xx) * bpp + c]; n += 1
                tmp[(y * dw + x) * bpp + c] = s // n
    # vertical
    out = bytearray(dw * dh * bpp)
    for y in range(dh):
        y0 = y * sh // dh; y1 = max(y0 + 1, (y + 1) * sh // dh)
        for x in range(dw):
            for c in range(bpp):
                s = 0; n = 0
                for yy in range(y0, y1):
                    s += tmp[(yy * dw + x) * bpp + c]; n += 1
                out[(y * dw + x) * bpp + c] = s // n
    return out

def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)

w, h, bd, ct, raw = read_png(src)
bpp = {0: 1, 2: 3, 4: 2, 6: 4}[ct]
px = unfilter(raw, w, h, bpp)

TARGET = 192
NEW = 144   # 144 enclosed in a transparent 192 canvas -> room for the round mask
small = box_resize(px, w, h, NEW, NEW, bpp)

canvas = bytearray(b"\x00" * (TARGET * TARGET * 4))
off = (TARGET - NEW) // 2
for y in range(NEW):
    for x in range(NEW):
        s = (y * NEW + x) * bpp
        d = ((y + off) * TARGET + (x + off)) * 4
        if bpp == 4:
            canvas[d:d+4] = small[s:s+4]
        elif bpp == 3:
            canvas[d:d+3] = small[s:s+3]; canvas[d+3] = 255
        else:
            g = small[s]; canvas[d:d+4] = bytes([g, g, g, 255])

rowbytes = TARGET * 4
raw_out = b"".join(b"\x00" + bytes(canvas[y*rowbytes:(y+1)*rowbytes]) for y in range(TARGET))
png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", TARGET, TARGET, 8, 6, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(raw_out, 9))
       + chunk(b"IEND", b""))
open(dst, "wb").write(png)
print("   icon ->", dst, len(png), "bytes")
PY

# ---- manifest (targetSdk 33 so Android 13+ can install it) ----
cat > "$BUILD/AndroidManifest.xml" << EOF
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.mt5smart.signalai"
    android:versionCode="$VCODE"
    android:versionName="$VNAME">
    <uses-sdk android:minSdkVersion="21" android:targetSdkVersion="33" />
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <application
        android:label="BrightSignal"
        android:icon="@drawable/ic_launcher"
        android:usesCleartextTraffic="true"
        android:hardwareAccelerated="true"
        android:theme="@android:style/Theme.NoTitleBar">
        <activity
            android:name="com.mt5smart.signalai.MainActivity"
            android:label="BrightSignal"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
EOF

# ---- WebView host activity ----
cat > "$BUILD/smali/com/mt5smart/signalai/MainActivity.smali" << 'EOF'
.class public Lcom/mt5smart/signalai/MainActivity;
.super Landroid/app/Activity;
.source "MainActivity.java"

.field private webView:Landroid/webkit/WebView;

.method public constructor <init>()V
    .registers 1
    invoke-direct {p0}, Landroid/app/Activity;-><init>()V
    return-void
.end method

.method protected onCreate(Landroid/os/Bundle;)V
    .registers 5

    invoke-super {p0, p1}, Landroid/app/Activity;->onCreate(Landroid/os/Bundle;)V

    new-instance v0, Landroid/webkit/WebView;
    invoke-direct {v0, p0}, Landroid/webkit/WebView;-><init>(Landroid/content/Context;)V
    iput-object v0, p0, Lcom/mt5smart/signalai/MainActivity;->webView:Landroid/webkit/WebView;

    invoke-virtual {v0}, Landroid/webkit/WebView;->getSettings()Landroid/webkit/WebSettings;
    move-result-object v1

    const/4 v2, 0x1
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setJavaScriptEnabled(Z)V
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setDomStorageEnabled(Z)V
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setUseWideViewPort(Z)V
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setLoadWithOverviewMode(Z)V
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setAllowFileAccess(Z)V
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setAllowFileAccessFromFileURLs(Z)V
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setAllowUniversalAccessFromFileURLs(Z)V

    const/4 v2, 0x0
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setMixedContentMode(I)V

    new-instance v2, Landroid/webkit/WebViewClient;
    invoke-direct {v2}, Landroid/webkit/WebViewClient;-><init>()V
    invoke-virtual {v0, v2}, Landroid/webkit/WebView;->setWebViewClient(Landroid/webkit/WebViewClient;)V

    new-instance v2, Landroid/webkit/WebChromeClient;
    invoke-direct {v2}, Landroid/webkit/WebChromeClient;-><init>()V
    invoke-virtual {v0, v2}, Landroid/webkit/WebView;->setWebChromeClient(Landroid/webkit/WebChromeClient;)V

    invoke-virtual {p0, v0}, Landroid/app/Activity;->setContentView(Landroid/view/View;)V

    const-string v2, "file:///android_asset/index.html"
    invoke-virtual {v0, v2}, Landroid/webkit/WebView;->loadUrl(Ljava/lang/String;)V

    return-void
.end method

.method public onBackPressed()V
    .registers 3

    iget-object v0, p0, Lcom/mt5smart/signalai/MainActivity;->webView:Landroid/webkit/WebView;
    if-eqz v0, :call_super

    invoke-virtual {v0}, Landroid/webkit/WebView;->canGoBack()Z
    move-result v1
    if-eqz v1, :call_super

    invoke-virtual {v0}, Landroid/webkit/WebView;->goBack()V
    return-void

    :call_super
    invoke-super {p0}, Landroid/app/Activity;->onBackPressed()V
    return-void
.end method
EOF

# ---- compile, package, align, sign ----
java -jar /usr/share/java/smali.jar assemble "$BUILD/smali" -o "$BUILD/classes.dex"
aapt package -f -M "$BUILD/AndroidManifest.xml" -S "$BUILD/res" -A "$BUILD/assets" \
     -I /usr/share/android-framework-res/framework-res.apk -F "$BUILD/unaligned.apk"
( cd "$BUILD" && aapt add unaligned.apk classes.dex > /dev/null )
zipalign -f -p 4 "$BUILD/unaligned.apk" "$BUILD/aligned.apk"

# ---- signing key: reuse the one already in use, so updates install over the old app ----
KEYSTORE="$HERE/brightsignal.keystore"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v -keystore "$KEYSTORE" -alias brightsignal -keyalg RSA -keysize 2048 \
          -validity 10000 -storepass brightsignal -keypass brightsignal \
          -dname "CN=BrightSignal, OU=Signals, O=BrightSignal, L=Dhaka, S=Dhaka, C=BD" > /dev/null 2>&1
fi

apksigner sign --ks "$KEYSTORE" --ks-pass pass:brightsignal --key-pass pass:brightsignal \
          --out "$APK" "$BUILD/aligned.apk"
apksigner verify --verbose "$APK" | head -5

rm -rf "$BUILD"
echo "==> DONE: $APK ($(du -h "$APK" | cut -f1))"
