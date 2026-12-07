# Command Table device preview

The same game and controller navigation ship in the Android/Quest APK and the Windows x64 executable. The game shell is bundled for first launch offline. Import each new deck while online for Scryfall lookup. Saved decks and games live in the app's own local storage. Existing browser saves belong to their original browser profile and address.

## Install and play

- **Windows x64 / ROG Ally:** run Command-Table-Windows-x64.exe. Keep its console window open during play. The launcher serves the bundled files at http://127.0.0.1:47683/ and opens Edge or Chrome in an app window, with the default browser as fallback. Reuse the same browser and profile for saved progress. Close the launcher window to stop the local server. The preview executable is unsigned.
- **Android:** open Command-Table-Android-Quest.apk on the device and use the Android package installer. If prompted, allow installation from the app opening this file. Launch Command Table. Requires Android 8+ and a current system WebView. The APK carries a preview signature.
- **Meta Quest:** use the same APK as a 2D panel. On a developer-mode headset connected by USB, accept the device debugging prompt and run `adb install -r Command-Table-Android-Quest.apk` from Android Platform Tools on the computer. Open Command Table from the headset’s Unknown Sources library. Headset models and OS builds require physical acceptance.
- **Controllers:** pair the Xbox or 8BitDo controller in the device's Bluetooth settings, or connect using a supported USB mode. On Windows, use the controller's Xbox/XInput mode when offered. On Android/Quest, use the mode your controller model identifies for Android. D-pad or left stick moves focus, the Xbox-position A button activates, B closes a sheet or returns where a Back control exists. Left/right changes a focused list or volume slider. Text and system file pickers use the system’s normal input. Use a disposable test profile for first-device trials.

## Rebuild

Run `npm ci` and `npm run build:device`. The static package is in dist/device. Run `bash packaging/build-windows.sh` with a Go toolchain. For the APK, set ANDROID_BUILD_TOOLS to Android build-tools 35, ANDROID_JAR to the platform 35 android.jar, CT_KEYSTORE to your signing keystore and CT_KEYSTORE_PASS to its password. Run `bash packaging/build-android.sh` with javac available, or set ECJ_JAR to the Eclipse Java compiler jar. Keep the signing identity private and stable for in-place updates. The preview key is separate from a future distribution key. Uninstalling an APK or clearing its data removes that installation's local saves.

## Verification

Run the standard repository regressions. Serve the static bundle on loopback, then run `node scripts/controller-browser.mjs URL` and `node scripts/device-game-browser.mjs URL`. To check the Android branch, extract assets/web from the signed APK and pass its directory as the third argument: `node scripts/device-game-browser.mjs unused /absolute/path/to/assets/web`. This replays the packaged files in Chromium and injects Android controller actions at the web boundary. Device tests cover installation, input pairing, file selection, suspend/resume, and a cold offline match on each target.
