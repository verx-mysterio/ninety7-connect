# Ninety7 Connect — Native Mobile App Wrapper (Android / iOS)

Most school staff can install **Ninety7 Connect** directly from Chrome / Safari (**Install App / Add to Home Screen**) with zero app-store setup, full offline message cache, push notifications, and Android Share Menu integration.

If you also want a standalone `.apk` or `.aab` package for Play Store or sideloading:

1. From this folder (`apps/mobile`):
   ```bash
   npm install
   npx cap add android
   npx cap sync android
   npx cap open android
   ```
2. Update `"server.url"` inside `capacitor.config.json` if you use a custom domain.
3. Build -> Build APK(s) in Android Studio.
