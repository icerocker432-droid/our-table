package ru.dndtable.app;

import android.net.Uri;
import android.text.TextUtils;

import java.util.Locale;

/**
 * Normalises the address of the self-hosted server.
 *
 * Players type whatever they see in the server console, so the app accepts
 * "192.168.1.10:3000", "http://192.168.1.10:3000/" and similar variants and
 * turns them into a canonical base URL.
 */
final class ServerUrl {
    /** Suggested address; any LAN host can be entered instead. */
    static final String DEFAULT = "http://192.168.1.100:3000";

    private ServerUrl() {}

    /**
     * Returns a canonical http(s) base URL without a trailing slash.
     *
     * @return the canonical URL, or {@code null} when the value cannot be used
     *         as a server address
     */
    static String normalize(String raw) {
        if (raw == null) return null;

        String value = raw.trim();
        if (value.isEmpty()) return null;
        if (!value.matches("(?i)^[a-z][a-z0-9+.\\-]*://.*")) {
            value = "http://" + value;
        }

        Uri uri = Uri.parse(value);
        String scheme = uri.getScheme();
        if (scheme == null) return null;

        scheme = scheme.toLowerCase(Locale.US);
        if (!"http".equals(scheme) && !"https".equals(scheme)) return null;
        if (TextUtils.isEmpty(uri.getHost())) return null;

        while (value.endsWith("/")) {
            value = value.substring(0, value.length() - 1);
        }
        return value;
    }

    /**
     * Returns "host:port" for a URL, used to decide whether a link belongs to
     * the table server or should open in the system browser.
     */
    static String hostKey(String url) {
        if (url == null) return null;

        Uri uri = Uri.parse(url);
        String host = uri.getHost();
        if (host == null) return null;

        int port = uri.getPort();
        if (port < 0) {
            port = "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
        }
        return host.toLowerCase(Locale.US) + ":" + port;
    }
}
