package ru.dndtable.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Android shell for the self-hosted D&D table.
 *
 * The web client is bundled inside the APK and served to the WebView from the
 * assets folder on a synthetic origin, so the app starts with no network at
 * all: a player can build a character and a DM can prepare an adventure on the
 * device. The self-hosted server is optional and only needed to sit at one
 * table; its address is stored in preferences and used by the web client
 * itself (HTTP + Socket.IO), never as the page the WebView loads.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "dnd_table";
    private static final String KEY_SERVER = "server_url";
    private static final String BRIDGE_NAME = "AndroidBridge";

    /** Synthetic origin for the bundled client; every request is intercepted. */
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String ASSET_URL = "http://" + ASSET_HOST + "/";
    private static final String WEB_ROOT = "web";

    private static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT;
    private static final int WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    private WebView webView;
    private ProgressBar progress;
    private ScrollView gate;
    private TextView gateDetail;
    private TextView gateNote;

    private volatile String serverUrl;
    private volatile String pageHost;
    private boolean pageFailed;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        serverUrl = ServerUrl.normalize(prefs.getString(KEY_SERVER, null));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));

        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(MATCH, MATCH));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(ColorStateList.valueOf(getColor(R.color.gold)));
        progress.setBackgroundColor(android.graphics.Color.TRANSPARENT);
        root.addView(progress, new FrameLayout.LayoutParams(MATCH, Ui.dp(this, 2), Gravity.TOP));

        gate = buildGate();
        root.addView(gate, new FrameLayout.LayoutParams(MATCH, MATCH));

        setContentView(root);
        configureWebView();
        loadApp();
    }

    private void loadApp() {
        pageFailed = false;
        webView.loadUrl(ASSET_URL);
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        // One fixed scale: no pinch-zoom, no on-screen zoom buttons, and no
        // system font scaling that would resize the app's own layout.
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " DNDTableApp/1.1");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setBackgroundColor(getColor(R.color.bg));
        webView.setWebViewClient(new Client());
        webView.setWebChromeClient(new Chrome());
        webView.addJavascriptInterface(new Bridge(), BRIDGE_NAME);
    }

    /**
     * Fallback screen for a broken bundle or a WebView failure. It is not a
     * server prompt any more: the client always starts on its own.
     */
    private ScrollView buildGate() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(getColor(R.color.bg));
        scroll.setVisibility(View.GONE);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(Ui.dp(this, 26), Ui.dp(this, 30), Ui.dp(this, 26), Ui.dp(this, 30));
        scroll.addView(box, new ScrollView.LayoutParams(MATCH, WRAP));

        ImageView mark = new ImageView(this);
        mark.setImageResource(R.drawable.ic_mark);
        mark.setScaleType(ImageView.ScaleType.FIT_CENTER);
        mark.setPadding(Ui.dp(this, 15), Ui.dp(this, 15), Ui.dp(this, 15), Ui.dp(this, 15));
        mark.setBackground(
                Ui.shape(
                        getColor(R.color.bg_soft),
                        Ui.dp(this, 20),
                        Math.max(1, Ui.dp(this, 1)),
                        getColor(R.color.gold_dim)));
        box.addView(mark, new LinearLayout.LayoutParams(Ui.dp(this, 64), Ui.dp(this, 64)));

        TextView title =
                Ui.text(this, getString(R.string.error_title), 21, getColor(R.color.gold_soft));
        title.setTypeface(Typeface.create(Typeface.SERIF, Typeface.BOLD));
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(MATCH, WRAP);
        titleParams.topMargin = Ui.dp(this, 18);
        box.addView(title, titleParams);

        gateDetail = Ui.text(this, getString(R.string.error_help), 13.5f, getColor(R.color.text_dim));
        gateDetail.setGravity(Gravity.CENTER);
        gateDetail.setLineSpacing(Ui.dp(this, 3), 1f);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(MATCH, WRAP);
        detailParams.topMargin = Ui.dp(this, 10);
        box.addView(gateDetail, detailParams);

        TextView retry = Ui.button(this, getString(R.string.retry), true);
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(MATCH, WRAP);
        retryParams.topMargin = Ui.dp(this, 22);
        box.addView(retry, retryParams);
        retry.setOnClickListener(
                new View.OnClickListener() {
                    @Override
                    public void onClick(View view) {
                        gate.setVisibility(View.GONE);
                        loadApp();
                    }
                });

        gateNote = Ui.text(this, "", 12, getColor(R.color.danger));
        gateNote.setGravity(Gravity.CENTER);
        gateNote.setLineSpacing(Ui.dp(this, 2), 1f);
        gateNote.setVisibility(View.GONE);
        LinearLayout.LayoutParams noteParams = new LinearLayout.LayoutParams(MATCH, WRAP);
        noteParams.topMargin = Ui.dp(this, 14);
        box.addView(gateNote, noteParams);

        return scroll;
    }

    private void showGate(String detail) {
        gate.setVisibility(View.VISIBLE);
        progress.setVisibility(View.GONE);

        if (detail == null || detail.isEmpty()) {
            gateNote.setVisibility(View.GONE);
        } else {
            gateNote.setText(detail);
            gateNote.setVisibility(View.VISIBLE);
        }
    }

    private String describe(WebResourceError error) {
        if (error == null) return null;

        switch (error.getErrorCode()) {
            case WebViewClient.ERROR_HOST_LOOKUP:
                return getString(R.string.error_host);
            case WebViewClient.ERROR_CONNECT:
            case WebViewClient.ERROR_IO:
                return getString(R.string.error_connect);
            case WebViewClient.ERROR_TIMEOUT:
                return getString(R.string.error_timeout);
            default:
                return String.valueOf(error.getDescription());
        }
    }

    private void openExternal(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (RuntimeException ignored) {
            // No installed app can open this link; stay where we are.
        }
    }

    private void promptServer() {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        String current = serverUrl == null ? ServerUrl.DEFAULT : serverUrl;
        input.setText(current);
        input.setSelection(current.length());
        input.setTextColor(getColor(R.color.text));
        input.setHintTextColor(getColor(R.color.text_faint));
        input.setHint(ServerUrl.DEFAULT);
        input.setBackground(
                Ui.shape(
                        getColor(R.color.bg_soft),
                        Ui.dp(this, 10),
                        Math.max(1, Ui.dp(this, 1)),
                        getColor(R.color.line)));
        input.setPadding(Ui.dp(this, 12), Ui.dp(this, 11), Ui.dp(this, 12), Ui.dp(this, 11));

        FrameLayout holder = new FrameLayout(this);
        int pad = Ui.dp(this, 22);
        holder.setPadding(pad, Ui.dp(this, 6), pad, 0);
        holder.addView(input, new FrameLayout.LayoutParams(MATCH, WRAP));

        final AlertDialog dialog =
                new AlertDialog.Builder(this, R.style.AppDialog)
                        .setTitle(R.string.change_server)
                        .setView(holder)
                        .setNegativeButton(R.string.cancel, null)
                        .setPositiveButton(R.string.connect, null)
                        .create();
        dialog.show();
        dialog.getWindow()
                .setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(
                        new View.OnClickListener() {
                            @Override
                            public void onClick(View view) {
                                String url =
                                        ServerUrl.normalize(input.getText().toString());
                                if (url == null) {
                                    input.setError(getString(R.string.bad_url));
                                    return;
                                }
                                dialog.dismiss();
                                pageFailed = false;
                                serverUrl = url;
                                getSharedPreferences(PREFS, MODE_PRIVATE)
                                        .edit()
                                        .putString(KEY_SERVER, url)
                                        .apply();
                                // The client reads the address from the bridge on
                                // every request, so a reload is enough to switch
                                // the active table server.
                                webView.reload();
                            }
                        });
    }

    private void askExit() {
        new AlertDialog.Builder(this, R.style.AppDialog)
                .setMessage(R.string.exit_message)
                .setNegativeButton(R.string.cancel, null)
                .setNeutralButton(
                        R.string.change_server,
                        new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface dialog, int which) {
                                promptServer();
                            }
                        })
                .setPositiveButton(
                        R.string.exit,
                        new android.content.DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(android.content.DialogInterface dialog, int which) {
                                finish();
                            }
                        })
                .show();
    }

    @Override
    public void onBackPressed() {
        if (gate.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        if (webView.canGoBack()) {
            webView.goBack();
            return;
        }
        askExit();
    }

    @Override
    protected void onPause() {
        // The auth cookie is HttpOnly and lives in the WebView store; flushing it
        // keeps the player logged in after the system kills the app.
        CookieManager.getInstance().flush();
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface(BRIDGE_NAME);
            webView.loadUrl("about:blank");
            webView.destroy();
        }
        super.onDestroy();
    }

    /** Keeps the bundled client inside the app and sends everything else to the system browser. */
    private final class Client extends WebViewClient {
        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            pageFailed = false;
            pageHost = ServerUrl.hostKey(url);
            progress.setVisibility(View.VISIBLE);
            progress.setProgress(5);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            progress.setVisibility(View.GONE);
            if (!pageFailed) gate.setVisibility(View.GONE);
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(
                WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri == null) return null;
            if (!ASSET_HOST.equalsIgnoreCase(uri.getHost())) return null;
            return serveAsset(uri);
        }

        @Override
        public void onReceivedError(
                WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            pageFailed = true;
            showGate(describe(error));
        }

        @Override
        public void onReceivedHttpError(
                WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (!request.isForMainFrame()) return;
            int status = response == null ? 0 : response.getStatusCode();
            if (status < 400) return;
            pageFailed = true;
            showGate(getString(R.string.error_http, status));
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            if (scheme == null) return false;

            scheme = scheme.toLowerCase(Locale.US);
            if ("http".equals(scheme) || "https".equals(scheme)) {
                if (ASSET_HOST.equalsIgnoreCase(uri.getHost())) return false;
                String target = ServerUrl.hostKey(uri.toString());
                if (target != null && target.equals(ServerUrl.hostKey(serverUrl))) return false;
                openExternal(uri);
                return true;
            }
            if ("mailto".equals(scheme) || "tel".equals(scheme) || "sms".equals(scheme)) {
                openExternal(uri);
                return true;
            }
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            progress.setProgress(newProgress);
            if (newProgress >= 100) progress.setVisibility(View.GONE);
        }

        /*
         * The client confirms destructive actions with `window.confirm`. The
         * WebView default prints «The page at "http://appassets…" says:» above
         * a Russian question — an English header naming an origin the player
         * has never seen. A themed dialog with the app's own strings looks
         * native and keeps the buttons in Russian.
         */
        @Override
        public boolean onJsConfirm(
                WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this, R.style.AppDialog)
                    .setMessage(message)
                    .setNegativeButton(
                            R.string.cancel,
                            new DialogInterface.OnClickListener() {
                                @Override
                                public void onClick(DialogInterface dialog, int which) {
                                    result.cancel();
                                }
                            })
                    .setPositiveButton(
                            android.R.string.ok,
                            new DialogInterface.OnClickListener() {
                                @Override
                                public void onClick(DialogInterface dialog, int which) {
                                    result.confirm();
                                }
                            })
                    .setOnCancelListener(
                            new DialogInterface.OnCancelListener() {
                                @Override
                                public void onCancel(DialogInterface dialog) {
                                    result.cancel();
                                }
                            })
                    .show();
            return true;
        }

        @Override
        public boolean onJsAlert(
                WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this, R.style.AppDialog)
                    .setMessage(message)
                    .setPositiveButton(
                            android.R.string.ok,
                            new DialogInterface.OnClickListener() {
                                @Override
                                public void onClick(DialogInterface dialog, int which) {
                                    result.confirm();
                                }
                            })
                    .setOnCancelListener(
                            new DialogInterface.OnCancelListener() {
                                @Override
                                public void onCancel(DialogInterface dialog) {
                                    result.cancel();
                                }
                            })
                    .show();
            return true;
        }
    }

    /**
     * Serves the bundled web client from {@code assets/web}. Unknown paths
     * without a file extension fall back to {@code index.html} so the SPA
     * router survives a reload on a deep link.
     */
    private WebResourceResponse serveAsset(Uri uri) {
        String path = uri.getPath();
        if (path == null) path = "/";
        if (path.contains("..")) return notFound();

        while (path.startsWith("/")) path = path.substring(1);
        if (path.isEmpty()) path = "index.html";

        String assetPath = WEB_ROOT + "/" + path;
        InputStream stream = openAsset(assetPath);

        if (stream == null) {
            if (path.contains(".")) return notFound();
            assetPath = WEB_ROOT + "/index.html";
            stream = openAsset(assetPath);
            if (stream == null) return notFound();
        }

        String mime = mimeOf(assetPath);
        Map<String, String> headers = new HashMap<>();
        headers.put(
                "Cache-Control",
                assetPath.endsWith("index.html") ? "no-store" : "no-cache");
        return new WebResourceResponse(
                mime, isText(mime) ? "utf-8" : null, 200, "OK", headers, stream);
    }

    private InputStream openAsset(String assetPath) {
        try {
            return getAssets().open(assetPath);
        } catch (IOException missing) {
            return null;
        }
    }

    private WebResourceResponse notFound() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(
                "text/plain",
                "utf-8",
                404,
                "Not Found",
                headers,
                new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeOf(String name) {
        String lower = name.toLowerCase(Locale.US);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".map") || lower.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private static boolean isText(String mime) {
        return mime.startsWith("text/")
                || "application/javascript".equals(mime)
                || "application/json".equals(mime)
                || "image/svg+xml".equals(mime);
    }

    /**
     * Exposed to the web client as {@code window.AndroidBridge}. The client only
     * uses it to offer "change server" in its own menu, so the address can be
     * fixed without reinstalling the APK.
     */
    private final class Bridge {
        @JavascriptInterface
        public boolean isApp() {
            return true;
        }

        @JavascriptInterface
        public String getServer() {
            return serverUrl == null ? "" : serverUrl;
        }

        @JavascriptInterface
        public void changeServer() {
            if (!bridgeAllowed()) return;
            runOnUiThread(
                    new Runnable() {
                        @Override
                        public void run() {
                            promptServer();
                        }
                    });
        }

        @JavascriptInterface
        public void reload() {
            if (!bridgeAllowed()) return;
            runOnUiThread(
                    new Runnable() {
                        @Override
                        public void run() {
                            loadApp();
                        }
                    });
        }
    }

    /** Only the bundled client (or the configured table server) may drive the shell. */
    private boolean bridgeAllowed() {
        String host = pageHost;
        if (host == null) return true;
        if (host.startsWith(ASSET_HOST + ":")) return true;
        String server = ServerUrl.hostKey(serverUrl);
        return server != null && server.equals(host);
    }
}
