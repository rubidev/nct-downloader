# Giữ các hàm cầu nối mà JavaScript trong WebView gọi tới (bản modern)
-keepclassmembers class pro.saigon.nctdownloader.NctBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface

# GeckoView dùng nhiều reflection / JNI (bản legacy)
-keep class org.mozilla.** { *; }
-dontwarn org.mozilla.**
-dontwarn **
