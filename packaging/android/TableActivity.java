package org.bitstested.commandtable;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.webkit.*;
import java.io.*;

public final class TableActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView game;
    private ValueCallback<Uri[]> fileResult;
    private String axis = "";
    private long nextMove;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        game = new WebView(this);
        setContentView(game);
        game.getSettings().setJavaScriptEnabled(true);
        game.getSettings().setDomStorageEnabled(true);
        game.getSettings().setAllowFileAccess(false);
        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !local(request.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!local(uri)) return null;
                String path = uri.getPath();
                if ("/".equals(path)) path = "/index.html";
                try {
                    if (path == null || path.contains("..") || path.contains("\\")) throw new IOException();
                    InputStream file = getAssets().open("web" + path);
                    return new WebResourceResponse(mime(path), null, file);
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Missing asset", null, new ByteArrayInputStream(new byte[0]));
                }
            }
        });
        game.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileResult != null) fileResult.onReceiveValue(null);
                fileResult = callback;
                try { startActivityForResult(params.createIntent(), 101); }
                catch (android.content.ActivityNotFoundException e) { fileResult.onReceiveValue(null); fileResult = null; }
                return true;
            }
        });
        game.loadUrl("https://" + HOST + "/");
    }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost());
    }

    private static String mime(String path) {
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 101 && fileResult != null) {
            fileResult.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileResult = null;
        }
    }

    private void move(String action) {
        // Only the fixed action names below reach the bundled page.
        game.evaluateJavascript("window.dispatchEvent(new CustomEvent('table-pad',{detail:'" + action + "'}))", null);
    }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        InputDevice device = e.getDevice();
        if (device == null || (!device.supportsSource(InputDevice.SOURCE_GAMEPAD) && !device.supportsSource(InputDevice.SOURCE_JOYSTICK)))
            return super.dispatchKeyEvent(e);
        String action;
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_BUTTON_A: action = "accept"; break;
            case KeyEvent.KEYCODE_BUTTON_B: action = "back"; break;
            case KeyEvent.KEYCODE_DPAD_LEFT: action = "left"; break;
            case KeyEvent.KEYCODE_DPAD_RIGHT: action = "right"; break;
            case KeyEvent.KEYCODE_DPAD_UP: action = "up"; break;
            case KeyEvent.KEYCODE_DPAD_DOWN: action = "down"; break;
            default: return super.dispatchKeyEvent(e);
        }
        if (e.getAction() == KeyEvent.ACTION_DOWN && (e.getRepeatCount() == 0 || (!action.equals("accept") && !action.equals("back"))))
            move(action);
        return true;
    }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent e) {
        if (!e.isFromSource(InputDevice.SOURCE_JOYSTICK)) return super.dispatchGenericMotionEvent(e);
        float x = e.getAxisValue(MotionEvent.AXIS_HAT_X), y = e.getAxisValue(MotionEvent.AXIS_HAT_Y);
        if (x == 0 && y == 0) { x = e.getAxisValue(MotionEvent.AXIS_X); y = e.getAxisValue(MotionEvent.AXIS_Y); }
        String direction = "";
        if (Math.max(Math.abs(x), Math.abs(y)) > 0.6)
            direction = Math.abs(x) > Math.abs(y) ? (x < 0 ? "left" : "right") : (y < 0 ? "up" : "down");
        long now = SystemClock.uptimeMillis();
        if (!direction.isEmpty() && (!direction.equals(axis) || now >= nextMove)) {
            move(direction); nextMove = now + (direction.equals(axis) ? 155 : 400);
        }
        axis = direction;
        return true;
    }
}
