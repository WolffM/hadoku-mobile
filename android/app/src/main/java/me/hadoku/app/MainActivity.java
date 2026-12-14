package me.hadoku.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.CookieManager;
import android.webkit.WebBackForwardList;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.WebViewListener;
import me.hadoku.app.library.LibraryActivity;
import me.hadoku.app.update.UpdateCheck;
import me.hadoku.app.web.PageMediaPlugin;
import me.hadoku.app.web.PageMediaService;

/**
 * The shell. Everything a visitor sees is the live site at capacitor.config.json's
 * server.url; this class exists so the two facts the spike has to prove show up in
 * logcat on every page load, and for nothing else yet:
 *
 *   1. the native layer can see the hadoku_session cookie the site set
 *      (HttpOnly hides it from page JavaScript, not from CookieManager);
 *   2. window.Capacitor exists inside a page served from hadoku.me, i.e. the
 *      bridge was injected into a remote document.
 *
 * Only PRESENCE is logged. The cookie value is a credential and never reaches
 * a log line.
 *
 * It also flushes the cookie store on every page load and whenever the app
 * leaves the foreground. Chromium writes cookies to disk only periodically,
 * and Capacitor flushes only on its CapacitorCookies path, which stays
 * disabled here; without this a sign-in followed by Android killing the app
 * could be lost, and the next launch would be signed out. On pause alone was
 * not enough: a kill that lands before the pause (Home then an immediate
 * force-stop, or a crash) lost a fresh session one time in three.
 *
 * And it owns Back: Capacitor core leaves Back to its optional App plugin, so
 * without this Back on any site left the app instead of returning to the page
 * before it. WebView history first; at the launcher, Android's own Back.
 *
 * And it keeps the launcher as home. The site's "home" links point at
 * hadoku.me/, which is the portfolio front page; in the app home is the
 * launcher, so a navigation to the site root goes back to the launcher entry
 * in history (or loads it, if there is none) instead. A link to the launcher
 * itself does the same (the sign-in page's "Continue without signing in" is
 * one), so it is never stacked on top of the page that linked to it and Back
 * from it still leaves the app.
 *
 * The app icon's long-press "Home" shortcut (res/xml/shortcuts.xml) sends
 * HOME, which does the same from wherever the app was left. A cold start
 * needs nothing: server.url is the launcher.
 *
 * And it opens the native Library, the one screen that is not the site: a
 * navigation to LibraryActivity.LINK (watchparty's lobby shows that link only
 * inside the app) starts it. Remote mode has no offline page of its own, only
 * a browser error, so a launch with no network opens the Library too.
 *
 * And on resume it asks UpdateCheck whether a newer release exists (at most
 * every 15 minutes), which offers to download it.
 *
 * And it registers PageMediaPlugin, which keeps the app alive while a page
 * plays sound (PageMediaService), and logs its own pause, resume and stop, so
 * a page that went quiet in the background can be read from logcat.
 */
public class MainActivity extends BridgeActivity {
    private static final String TAG = "HadokuShell";
    private static final String SITE = "https://hadoku.me";
    private static final String LAUNCHER = SITE + "/apps/";
    /** The launcher shortcut's action. */
    static final String HOME = "me.hadoku.app.HOME";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Before super: Bridge loads plugins before the first page, which is what puts
        // the page-media script in every document.
        registerPlugin(PageMediaPlugin.class);
        super.onCreate(savedInstanceState);
        // Edge-to-edge on every Android version, as Android 15+ enforces anyway.
        // SystemBars (insetsHandling 'native') pads the WebView by the bars on all
        // versions, so the page lays out the same everywhere. After super: it
        // reads the decor view, and reading it before BridgeActivity swaps the
        // splash theme for the app's builds the window with the splash theme's
        // title bar ("Hadoku" over the page on Android 14).
        EdgeToEdge.enable(this);
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (LibraryActivity.LINK.equals(request.getUrl().toString())) {
                    startActivity(LibraryActivity.intent(MainActivity.this));
                    return true;
                }
                if (isHome(request.getUrl())) {
                    goToLauncher(view);
                    return true;
                }
                return super.shouldOverrideUrlLoading(view, request);
            }
        });
        if (savedInstanceState == null && !Hadoku.online(this)) {
            startActivity(LibraryActivity.intent(this));
        }
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = bridge.getWebView();
                if (webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
        this.bridge.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView webView) {
                // A new document has no media yet; whatever the old one played is gone.
                PageMediaService.stop("navigation");
            }

            @Override
            public void onPageLoaded(WebView webView) {
                String url = webView.getUrl();
                CookieManager.getInstance().flush();
                String cookies = CookieManager.getInstance().getCookie(SITE);
                boolean session = cookies != null && cookies.contains("hadoku_session=");
                Log.i(TAG, "page loaded url=" + url + " hadoku_session=" + (session ? "present" : "absent"));
                webView.evaluateJavascript(
                    "(function(){var c=window.Capacitor;return c?('bridge:'+(typeof c.isNativePlatform==='function'&&c.isNativePlatform())):'bridge:none'})()",
                    v -> Log.i(TAG, "page loaded url=" + url + " " + v)
                );
            }
        });
    }

    /** The site root or the launcher: home, in the app. */
    private static boolean isHome(Uri url) {
        String path = url.getPath();
        boolean root = path == null || path.isEmpty() || path.equals("/");
        boolean launcher = "/apps".equals(path) || "/apps/".equals(path);
        return "https".equals(url.getScheme()) && "hadoku.me".equals(url.getHost()) && (root || launcher);
    }

    /** Back to the most recent launcher entry, so Back from there still leaves the app. */
    private static void goToLauncher(WebView webView) {
        WebBackForwardList history = webView.copyBackForwardList();
        for (int i = history.getCurrentIndex(); i >= 0; i--) {
            if (LAUNCHER.equals(history.getItemAtIndex(i).getUrl())) {
                webView.goBackOrForward(i - history.getCurrentIndex());
                return;
            }
        }
        webView.loadUrl(LAUNCHER);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // BridgeActivity also calls this from onCreate with the launch intent,
        // before the first page exists; that page is already the launcher.
        if (bridge != null && intent != null && HOME.equals(intent.getAction())) {
            WebView webView = bridge.getWebView();
            if (webView.copyBackForwardList().getSize() > 0) goToLauncher(webView);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        Log.i(TAG, "activity resumed");
        UpdateCheck.maybeCheck(this);
    }

    @Override
    public void onPause() {
        Log.i(TAG, "activity paused");
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    public void onStop() {
        Log.i(TAG, "activity stopped");
        super.onStop();
    }
}
