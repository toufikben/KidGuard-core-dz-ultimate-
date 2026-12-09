package com.kidguard.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.pm.ServiceInfo;
import android.net.VpnService;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.app.NotificationCompat;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Local DNS-sinkhole VPN (R4). No remote server: queries for blocked domains
 * get NXDOMAIN locally; everything else is forwarded to the device's upstream
 * DNS. No browsing data leaves the device.
 */
public class KidGuardVpnService extends VpnService {
    public static final String ACTION_START = "com.kidguard.app.VPN_START";
    public static final String ACTION_STOP = "com.kidguard.app.VPN_STOP";
    private static final String CHANNEL_ID = "KidGuardVpnChannel";
    private static final int NOTIFICATION_ID = 1338;

    private static final String PREFS = "kidguard_secure";
    private static final String POLICY_KEY = "kidguard.policy.v1";

    // SafeSearch CNAME endpoints. DNS answers are rewritten locally; no traffic
    // is proxied and no query is logged or sent to a third party.
    private static final String SAFE_GOOGLE = "forcesafesearch.google.com";
    private static final String SAFE_BING = "strict.bing.com";
    private static final String SAFE_YOUTUBE_STRICT = "restrict.youtube.com";
    private static final String SAFE_YOUTUBE_MODERATE = "restrictmoderate.youtube.com";
    private static final String SAFE_DUCKDUCKGO = "safe.duckduckgo.com";

    private Thread worker;
    private volatile boolean running = false;
    private volatile boolean blockAllInternet = false;
    private ParcelFileDescriptor tun;
    private SharedPreferences prefs;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null && intent.getAction() != null
                ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopVpn();
            return START_NOT_STICKY;
        }
        if (running) {
            blockAllInternet = shouldBlockAllInternet();
            return START_STICKY;
        }
        if (prepare(this) != null) {
            // User must approve in-app via VpnService.prepare() first.
            stopSelf();
            return START_NOT_STICKY;
        }
        startVpn();
        return START_STICKY;
    }

    private void startVpn() {
        try {
            MasterKey key = new MasterKey.Builder(this)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build();
            prefs = EncryptedSharedPreferences.create(this, PREFS, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        } catch (Exception e) {
            prefs = null;
        }
        blockAllInternet = shouldBlockAllInternet();
        Builder b = new Builder()
                .setSession("KidGuard — حماية الإنترنت")
                .setMtu(1500)
                .addAddress("10.111.222.1", 32)
                .addRoute("0.0.0.0", 0)
                .addDnsServer("10.111.222.2")
                .setBlocking(true);
        // System essentials bypass the tunnel.
        for (String p : new String[]{
                "com.android.vending", "com.google.android.gms",
                "com.google.android.apps.messaging", "com.kidguard.app"}) {
            try { b.addDisallowedApplication(p); } catch (Exception ignored) { }
        }
        tun = b.establish();
        if (tun == null) return;
        showNotification();
        running = true;
        worker = new Thread(this::runLoop, "kidguard-vpn");
        worker.start();
    }

    private void showNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID, "KidGuard VPN — حماية الإنترنت",
                    NotificationManager.IMPORTANCE_LOW);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent stop = new Intent(this, KidGuardVpnService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stop,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_lock_lock)
                .setContentTitle("KidGuard — فلترة المواقع نشطة")
                .setContentText("اتصال VPN محلي على الجهاز فقط — لا يُرسل أي سجل تصفّح.")
                .setContentIntent(pi)
                .addAction(android.R.drawable.ic_media_pause, "إيقاف", stopPi)
                .setOngoing(true)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, n);
        }
    }

    private void stopVpn() {
        running = false;
        if (worker != null) worker.interrupt();
        if (tun != null) {
            try { tun.close(); } catch (Exception ignored) { }
            tun = null;
        }
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        stopVpn();
        super.onDestroy();
    }

    /**
     * The parent (or the system) revoked VPN consent, or another VPN took over.
     * Record it so the dashboard shows that filtering stopped — never restart
     * silently, the parent must re-consent.
     */
    @Override
    public void onRevoke() {
        KidGuardWatchPlugin.recordEvent(this, "VPN_REVOKED", getPackageName(),
                "KidGuard", "أُوقف اتصال الفلترة (سحب الموافقة أو VPN آخر)", true);
        stopVpn();
        super.onRevoke();
    }

    /**
     * Upstream resolver for allowed domains: prefer the DNS servers of a
     * non-VPN network (school/carrier DNS often blocks external resolvers);
     * fall back to 1.1.1.1 when none is reported.
     */
    private InetAddress resolveUpstreamDns() {
        try {
            android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
            if (cm != null) {
                for (android.net.Network n : cm.getAllNetworks()) {
                    android.net.NetworkCapabilities cap = cm.getNetworkCapabilities(n);
                    if (cap == null || cap.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)) continue;
                    android.net.LinkProperties lp = cm.getLinkProperties(n);
                    if (lp != null) {
                        for (InetAddress a : lp.getDnsServers()) {
                            if (a != null) return a;
                        }
                    }
                }
            }
        } catch (Exception ignored) { }
        try { return InetAddress.getByName("1.1.1.1"); } catch (Exception ignored) { }
        return null;
    }

    private void runLoop() {
        FileInputStream in = new FileInputStream(tun.getFileDescriptor());
        FileOutputStream out = new FileOutputStream(tun.getFileDescriptor());
        final Object outLock = new Object();
        ByteBuffer packet = ByteBuffer.allocate(32767);
        Set<String> blocked = loadBlockedDomains();
        long blockedLoadedAt = System.currentTimeMillis();
        boolean safeSearchEnabled = false;
        String safeSearchMode = "OFF";
        JSONObject policyForSafe = readPolicy();
        if (policyForSafe != null) {
            JSONObject wf = policyForSafe.optJSONObject("webFilter");
            if (wf != null) {
                safeSearchEnabled = wf.optBoolean("safeSearch", false);
                safeSearchMode = wf.optString("mode", "OFF");
            }
        }
        InetAddress upstream = resolveUpstreamDns();

        try (DatagramSocket dns = new DatagramSocket(0)) {
            // The upstream socket must bypass our own tunnel or its queries
            // loop back into runLoop and allowed domains never resolve.
            // (Reaching this in practice also relies on com.kidguard.app
            // being in the disallowed-apps list; protect() is belt+braces.)
            try { protect(dns); } catch (Exception ignored) { }
            dns.setSoTimeout(400);
            while (running) {
                packet.clear();
                int len;
                try { len = in.read(packet.array()); } catch (Exception e) { break; }
                if (len <= 0) continue;
                byte[] raw = Arrays.copyOf(packet.array(), len);

                if (blockAllInternet) {
                    blockAllInternet = shouldBlockAllInternet();
                    if (blockAllInternet) continue; // bedtime: tunnel up, all traffic dropped
                }

                // IPv4 UDP -> DNS on port 53
                if (raw.length >= 28 && (raw[0] >> 4) == 4 && (raw[9] & 0xff) == 17) {
                    int ihl = (raw[0] & 0x0f) * 4;
                    int udp = ihl;
                    int srcPort = ((raw[udp] & 0xff) << 8) | (raw[udp + 1] & 0xff);
                    int dstPort = ((raw[udp + 2] & 0xff) << 8) | (raw[udp + 3] & 0xff);
                    if (dstPort == 53 && upstream != null) {
                        byte[] payload = Arrays.copyOfRange(raw, udp + 8, raw.length);
                        String name = extractDnsName(payload);
                        // Refresh the cached policy periodically: domains added
                        // in the dashboard while the tunnel is up must start
                        // being sinkholed without a tunnel restart (QA-verified
                        // stale-cache bug). Encrypted-prefs reads are not free,
                        // hence the 2s throttle instead of per-packet loads.
                        long nowMs = System.currentTimeMillis();
                        if (nowMs - blockedLoadedAt > 2000) {
                            blocked = loadBlockedDomains();
                            blockedLoadedAt = nowMs;
                            JSONObject pol = readPolicy();
                            if (pol != null) {
                                JSONObject wf = pol.optJSONObject("webFilter");
                                if (wf != null) {
                                    safeSearchEnabled = wf.optBoolean("safeSearch", false);
                                    safeSearchMode = wf.optString("mode", "OFF");
                                }
                            }
                        }
                        if (name != null && isBlocked(name, blocked)) {
                            byte[] response = nxdomain(payload);
                            if (response != null) {
                                byte[] reply = buildUdpReply(raw, response);
                                if (reply != null) { synchronized (outLock) { out.write(reply); } }
                                continue;
                            }
                        }
                        if (safeSearchEnabled && name != null) {
                            String target = safeCname(name, safeSearchMode);
                            if (target != null) {
                                byte[] answer = safeCnameResponse(payload, target);
                                if (answer != null) {
                                    byte[] reply = buildUdpReply(raw, answer);
                                    if (reply != null) { synchronized (outLock) { out.write(reply); } }
                                    continue;
                                }
                            }
                        }
                        // Forward on a per-query thread with its OWN protected
                        // socket: the shared loop thread used to block up to
                        // the socket timeout per query (allowed domains timed
                        // out under load), and a shared socket cannot pair
                        // concurrent responses anyway.
                        final byte[] queryPayload = payload;
                        final byte[] rawCopy = raw;
                        final InetAddress upstreamFinal = upstream;
                        new Thread(() -> {
                            DatagramSocket q = null;
                            try {
                                q = new DatagramSocket(0);
                                try { protect(q); } catch (Exception ignored) { }
                                q.setSoTimeout(3000);
                                q.connect(upstreamFinal, 53);
                                q.send(new DatagramPacket(queryPayload, queryPayload.length));
                                byte[] buf = new byte[4096];
                                DatagramPacket resp = new DatagramPacket(buf, buf.length);
                                q.receive(resp);
                                byte[] answer = Arrays.copyOf(resp.getData(), resp.getLength());
                                byte[] reply = buildUdpReply(rawCopy, answer);
                                if (reply != null) {
                                    synchronized (outLock) { out.write(reply); }
                                }
                            } catch (Exception e) {
                                android.util.Log.w("KidGuardVpn", "dns forward failed: " + e.getClass().getSimpleName());
                            } finally {
                                if (q != null) q.close();
                            }
                        }, "kidguard-dns").start();
                        continue;
                    }
                    // Block DNS-over-TLS (853) and QUIC (UDP/443) explicitly.
                    if (dstPort == 853 || (srcPort == 443 || dstPort == 443)) continue;
                }
                // All other packets: pass through untouched (no interception, no logging).
                synchronized (outLock) { out.write(raw); }
            }
        } catch (Exception e) {
            // tunnel closed
        }
    }

    /** Parse the first question name from a DNS query (labels + root byte). */
    private String extractDnsName(byte[] dns) {
        try {
            if (dns.length < 12) return null;
            StringBuilder sb = new StringBuilder();
            int i = 12;
            while (i < dns.length && (dns[i] & 0xff) != 0) {
                int len = dns[i] & 0xff;
                if (len == 0 || i + 1 + len > dns.length) return null;
                if (sb.length() > 0) sb.append('.');
                sb.append(new String(dns, i + 1, len, "UTF-8"));
                i += len + 1;
            }
            return sb.toString().toLowerCase(Locale.ROOT);
        } catch (Exception e) {
            return null;
        }
    }

    /** Build an NXDOMAIN response preserving the query ID and question section. */
    private byte[] nxdomain(byte[] query) {
        if (query.length < 12) return null;
        int qEnd = 12;
        while (qEnd < query.length && (query[qEnd] & 0xff) != 0) qEnd += (query[qEnd] & 0xff) + 1;
        qEnd += 1; // root label
        int questionLen = Math.max(0, Math.min(query.length - qEnd, 4));
        int total = 12 + questionLen + 4;
        ByteBuffer b = ByteBuffer.allocate(total);
        b.put(query, 0, 2);                 // ID
        b.put(new byte[]{ (byte)0x81, (byte)0x83 }); // QR=1, RD=1, RA=1, RCODE=3 (NXDOMAIN)
        b.put(new byte[]{0, 0});            // QDCOUNT = 1
        b.put(new byte[]{0, 0});            // ANCOUNT = 0
        b.put(new byte[]{0, 0});            // NSCOUNT = 0
        b.put(new byte[]{0, 0});            // ARCOUNT = 0
        b.put(query, qEnd, questionLen);
        b.put(new byte[]{0, 0, 0, 0});
        return b.array();
    }

    /** Wrap a DNS payload into a UDP packet addressed back to the tunnel peer. */
    private byte[] buildUdpReply(byte[] originalIp, byte[] payload) {
        try {
            int ihl = (originalIp[0] & 0x0f) * 4;
            int udp = ihl;
            int srcPort = ((originalIp[udp] & 0xff) << 8) | (originalIp[udp + 1] & 0xff);
            int sport = ((originalIp[udp + 2] & 0xff) << 8) | (originalIp[udp + 3] & 0xff);
            byte[] srcIp = Arrays.copyOfRange(originalIp, 12, 16);
            byte[] dstIp = Arrays.copyOfRange(originalIp, 16, 20);
            int udpLen = 8 + payload.length;
            ByteBuffer out = ByteBuffer.allocate(ihl + udpLen);
            out.put((byte)0x45); out.put((byte)0);
            out.putShort((short)(ihl + udpLen));
            out.putShort((short)0x1234); out.putShort((short)0);
            out.put((byte)64); out.put((byte)17); out.putShort((short)0);
            out.put(dstIp); out.put(srcIp);
            out.putShort((short)sport); out.putShort((short)srcPort);
            out.putShort((short)udpLen); out.putShort((short)0);
            out.put(payload);
            // The IPv4 header checksum MUST be valid or the kernel drops the
            // packet on TUN delivery — with a zero checksum every synthetic
            // reply (NXDOMAIN and forwarded answers alike) was discarded and
            // all resolution through the tunnel failed. UDP checksum 0 is
            // legal for IPv4 and is left as-is.
            byte[] pkt = out.array();
            int sum = 0;
            for (int i = 0; i < ihl; i += 2) {
                sum += ((pkt[i] & 0xff) << 8) | (pkt[i + 1] & 0xff);
            }
            while ((sum >> 16) != 0) sum = (sum & 0xffff) + (sum >> 16);
            int csum = (~sum) & 0xffff;
            pkt[10] = (byte) (csum >> 8);
            pkt[11] = (byte) csum;
            return pkt;
        } catch (Exception e) {
            return null;
        }
    }

    /** Map a search engine hostname to its SafeSearch CNAME target. */
    private String safeCname(String host, String mode) {
        boolean strict = "STRICT".equalsIgnoreCase(mode);
        String h = host.toLowerCase(Locale.ROOT);
        if (h.equals("google.com") || h.endsWith(".google.com")) return SAFE_GOOGLE;
        if (h.equals("bing.com") || h.endsWith(".bing.com")) return SAFE_BING;
        if (h.equals("youtube.com") || h.endsWith(".youtube.com") || h.equals("youtu.be")) {
            return strict ? SAFE_YOUTUBE_STRICT : SAFE_YOUTUBE_MODERATE;
        }
        if (h.equals("duckduckgo.com") || h.endsWith(".duckduckgo.com")) return SAFE_DUCKDUCKGO;
        return null;
    }

    /**
     * Build a local DNS answer: CNAME to the SafeSearch endpoint plus its A
     * record. Resolving the endpoint happens in the app process, which is
     * excluded from the tunnel, so there is no recursion.
     */
    private byte[] safeCnameResponse(byte[] query, String target) {
        try {
            InetAddress addr = InetAddress.getByName(target);
            byte[] ip = addr.getAddress();
            if (ip.length != 4) return null;
            int qEnd = 12;
            while (qEnd < query.length && (query[qEnd] & 0xff) != 0) qEnd += (query[qEnd] & 0xff) + 1;
            qEnd += 1;
            int questionLen = Math.max(0, Math.min(query.length - qEnd, 4));
            byte[] cname = encodeName(target);
            byte[] question = Arrays.copyOfRange(query, qEnd, qEnd + questionLen);
            int targetOffset = 12 + questionLen + 16;
            int total = targetOffset + cname.length + 16 + 4;
            ByteBuffer b = ByteBuffer.allocate(total);
            b.put(query, 0, 2);                       // ID
            b.put(new byte[]{ (byte)0x81, (byte)0x80 }); // QR=1, RD=1, RA=1, NOERROR
            b.put(new byte[]{0, 1});                  // QDCOUNT
            b.put(new byte[]{0, 2});                  // ANCOUNT
            b.put(new byte[]{0, 0});                  // NSCOUNT
            b.put(new byte[]{0, 0});                  // ARCOUNT
            b.put(question);
            // CNAME answer
            b.put(new byte[]{ (byte)0xc0, 0x0c });    // NAME = pointer to question
            b.put(new byte[]{0, 5});                  // TYPE CNAME
            b.put(new byte[]{0, 1});                  // CLASS IN
            b.putInt(300);                            // TTL 5 min
            b.putShort((short) cname.length);
            b.put(cname);
            // A answer for the SafeSearch endpoint
            int ptr = 0xc000 | targetOffset;
            b.put(new byte[]{ (byte)((ptr >>> 8) & 0xff), (byte)(ptr & 0xff) });
            b.put(new byte[]{0, 1});                  // TYPE A
            b.put(new byte[]{0, 1});                  // CLASS IN
            b.put(new byte[]{0, 0, 0, (byte)300});
            b.put(new byte[]{0, 4});
            b.put(ip);
            return b.array();
        } catch (Exception e) {
            return null;
        }
    }

    private byte[] encodeName(String fqdn) {
        String[] labels = fqdn.split("\\.");
        ByteBuffer b = ByteBuffer.allocate(fqdn.length() + 2);
        for (String label : labels) {
            b.put((byte) label.length());
            b.put(label.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        }
        b.put((byte) 0);
        return b.array();
    }

    /** Policy is stored encrypted by the WebView layer — read the same store. */
    private JSONObject readPolicy() {
        SharedPreferences p = prefs != null ? prefs : getSharedPreferences(PREFS, MODE_PRIVATE);
        String raw;
        try {
            raw = p.getString(POLICY_KEY, null);
        } catch (Exception e) {
            return null;
        }
        if (raw == null) return null;
        try {
            return new JSONObject(raw);
        } catch (Exception e) {
            return null;
        }
    }

    /** True while an enabled BLOCK_INTERNET_ONLY schedule covers right now. */
    private boolean shouldBlockAllInternet() {
        JSONObject policy = readPolicy();
        if (policy == null) return false;
        JSONArray schedules = policy.optJSONArray("schedules");
        if (schedules == null) return false;
        long nowMs = System.currentTimeMillis();
        java.util.Calendar c = java.util.Calendar.getInstance();
        c.setTimeInMillis(nowMs);
        int day = c.get(java.util.Calendar.DAY_OF_WEEK) - 1;
        if (day == 0) day = 7;
        int minute = c.get(java.util.Calendar.HOUR_OF_DAY) * 60 + c.get(java.util.Calendar.MINUTE);
        for (int i = 0; i < schedules.length(); i++) {
            try {
                JSONObject s = schedules.getJSONObject(i);
                if (!s.optBoolean("enabled", false)) continue;
                if (!"BLOCK_INTERNET_ONLY".equals(s.optString("behavior", ""))) continue;
                JSONArray windows = s.optJSONArray("windows");
                if (windows == null || !windowMatches(windows, day, minute)) continue;
                return true;
            } catch (Exception ignored) { }
        }
        return false;
    }

    private boolean windowMatches(JSONArray windows, int day, int minute) {
        for (int i = 0; i < windows.length(); i++) {
            try {
                JSONObject w = windows.getJSONObject(i);
                JSONArray days = w.optJSONArray("daysOfWeek");
                if (days != null && days.length() > 0 && !containsInt(days, day)) continue;
                int start = w.optInt("startMinuteOfDay", 0);
                int end = w.optInt("endMinuteOfDay", 0);
                if (start == end) continue;
                if (start < end) {
                    if (minute >= start && minute < end) return true;
                } else {
                    if (minute >= start) return true;
                    if (minute < end) {
                        int prev = day == 1 ? 7 : day - 1;
                        if (days == null || days.length() == 0 || containsInt(days, prev)) return true;
                    }
                }
            } catch (Exception ignored) { }
        }
        return false;
    }

    private boolean containsInt(JSONArray arr, int value) {
        for (int i = 0; i < arr.length(); i++) if (arr.optInt(i) == value) return true;
        return false;
    }

    private Set<String> loadBlockedDomains() {
        Set<String> set = new HashSet<>();
        // Baseline always-blocked: adult content + DNS-over-HTTPS endpoints.
        String[] base = {
            "pornhub.com", "xvideos.com", "xnxx.com", "redtube.com", "youporn.com",
            "xhamster.com", "tube8.com", "spankbang.com", "brazzers.com", "porn.com",
            "sex.com", "adult.com", "livejasmin.com", "chaturbate.com", "eporner.com",
            "dns.google", "cloudflare-dns.com", "mozilla.cloudflare-dns.com",
            "doh.opendns.com", "dns.quad9.net", "doh.cleanbrowsing.org",
            "dns.adguard.com", "doh.libredns.gr"
        };
        for (String s : base) set.add(s.trim().toLowerCase(Locale.ROOT));

        try {
            JSONObject policy = readPolicy();
            if (policy == null) return set;
            JSONObject wf = policy.optJSONObject("webFilter");
            if (wf == null || !wf.optBoolean("enabled", false)) return set;
            JSONArray custom = wf.optJSONArray("customBlockedDomains");
            if (custom != null) {
                for (int i = 0; i < custom.length(); i++) {
                    String d = custom.optString(i).toLowerCase(Locale.ROOT).trim();
                    if (!d.isEmpty()) set.add(d);
                }
            }
            JSONArray allowed = wf.optJSONArray("customAllowedDomains");
            if (allowed != null) {
                for (int i = 0; i < allowed.length(); i++) {
                    set.remove(allowed.optString(i).toLowerCase(Locale.ROOT).trim());
                }
            }
        } catch (Exception ignored) { }
        return set;
    }

    private boolean isBlocked(String host, Set<String> blocked) {
        String h = host.toLowerCase(Locale.ROOT);
        while (true) {
            if (blocked.contains(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0) return false;
            h = h.substring(dot + 1);
        }
    }
}
