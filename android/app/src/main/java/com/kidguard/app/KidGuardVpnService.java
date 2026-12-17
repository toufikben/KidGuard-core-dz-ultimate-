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
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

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
    // Mirror the dashboard toggles. They were previously always-on in the
    // tunnel: turning "block QUIC" off changed nothing and the UI lied.
    private volatile boolean blockQuic = true;
    private volatile boolean blockDoh = true;
    private ParcelFileDescriptor tun;
    private SharedPreferences prefs;

    private static volatile boolean RUNNING = false;
    public static boolean isRunning() { return RUNNING; }

    // Bounded forwarding pool: a DNS flood must drop queries, not threads.
    private final ExecutorService dnsExecutor = new ThreadPoolExecutor(8, 8, 0L,
            TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(64), r -> {
                Thread t = new Thread(r, "kidguard-dns");
                t.setDaemon(true);
                return t;
            }, new ThreadPoolExecutor.AbortPolicy());

    private volatile String safeAddrHost;
    private volatile InetAddress safeAddrCached;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null && intent.getAction() != null
                ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopVpn();
            return START_NOT_STICKY;
        }
        // A start must never override an explicit user stop (the notification's
        // "stop protection" action). Before this guard the JS schedule effect
        // re-ran every 60s and resurrected the tunnel the user had just turned
        // off — protection returning against a stated command, invisibly.
        // Only ACTION_START_PROTECTION (opening the app) clears the flag.
        if (getSharedPreferences("kidguard_protection", MODE_PRIVATE)
                .getBoolean("stopped_by_user", false)) {
            android.util.Log.i("KidGuardVpn", "user stopped protection; refusing scheduled start");
            stopSelf();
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
        tun = buildTun(true);
        if (tun == null) tun = buildTun(false); // OEMs that reject v6 builder entries
        if (tun == null) {
            // Consent revoked mid-start: stop cleanly instead of dying as a
            // started-but-never-foreground service (DidNotStartInTime crash).
            android.util.Log.w("KidGuardVpn", "establish() returned null; stopping");
            stopSelf();
            return;
        }
        try {
            showNotification();
        } catch (Exception e) {
            android.util.Log.w("KidGuardVpn", "startForeground failed", e);
            try { tun.close(); } catch (Exception ignored) { }
            tun = null;
            stopSelf();
            return;
        }
        running = true;
        RUNNING = true;
        if (worker != null && worker.isAlive()) {
            worker.interrupt();
            try { worker.join(500); } catch (InterruptedException ignored) { }
        }
        worker = new Thread(this::runLoop, "kidguard-vpn");
        worker.start();
    }

    private ParcelFileDescriptor buildTun(boolean ipv6) {
        Builder b = new Builder()
                .setSession("KidGuard — حماية الإنترنت")
                .setMtu(1500)
                .addAddress("10.111.222.1", 32)
                .addRoute("0.0.0.0", 0)
                .addDnsServer("10.111.222.2")
                .setBlocking(true);
        if (ipv6) {
            // Capture IPv6 too: without a v6 route, v6 DNS/traffic bypasses the
            // tunnel entirely and blocked domains resolve over v6. The loop
            // drops non-IPv4 packets, so dual-stack apps fail over to v4.
            try {
                b.addAddress("fd00:1::1", 128);
                b.addRoute("::", 0);
                b.addDnsServer("2001:4860:4860::8888");
            } catch (Exception ignored) { }
        }
        // System essentials bypass the tunnel.
        for (String p : new String[]{
                "com.android.vending", "com.google.android.gms",
                "com.google.android.apps.messaging", "com.kidguard.app"}) {
            try { b.addDisallowedApplication(p); } catch (Exception ignored) { }
        }
        return b.establish();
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
        RUNNING = false;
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
                blockDoh = wf.optBoolean("blockDoh", true);
                blockQuic = wf.optBoolean("blockQuic", true);
            }
        }
        InetAddress upstream = resolveUpstreamDns();

        long lastBlockCheck = 0;
        long lastUpstreamResolve = System.currentTimeMillis();
        try {
            while (running) {
                packet.clear();
                int len;
                try { len = in.read(packet.array()); } catch (Exception e) { break; }
                // EOF (-1) means the tun fd was closed underneath us (consent
                // revoked, another VPN took over, stop in flight). Treating it
                // like a short read spun this loop at 100% CPU forever while
                // the notification still claimed filtering was active. Stop the
                // service instead of returning with a dead tunnel.
                if (len < 0) {
                    android.util.Log.i("KidGuardVpn", "tun EOF; stopping tunnel");
                    stopVpn();
                    return;
                }
                if (len == 0) continue;
                byte[] raw = Arrays.copyOf(packet.array(), len);

                // Periodic re-evaluation regardless of current state, so a
                // BLOCK_INTERNET_ONLY schedule that becomes active while the
                // tunnel is already up actually engages (5s throttle bounds
                // the encrypted-prefs read cost). Upstream DNS is likewise
                // re-resolved so Wi-Fi/cellular switches don't strand queries
                // on a dead resolver.
                long now0 = System.currentTimeMillis();
                if (now0 - lastBlockCheck > 5000) {
                    lastBlockCheck = now0;
                    blockAllInternet = shouldBlockAllInternet();
                }
                if (now0 - lastUpstreamResolve > 60_000) {
                    lastUpstreamResolve = now0;
                    InetAddress refreshed = resolveUpstreamDns();
                    if (refreshed != null) upstream = refreshed;
                }
                if (blockAllInternet) continue; // bedtime: tunnel up, all traffic dropped
                if ((raw[0] >> 4) != 4) continue; // IPv6 captured by route: dropped (no v6 bypass)
                try {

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
                                    blockDoh = wf.optBoolean("blockDoh", true);
                                    blockQuic = wf.optBoolean("blockQuic", true);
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
                        try {
                            dnsExecutor.execute(() -> {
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
                            });
                        } catch (java.util.concurrent.RejectedExecutionException dropped) {
                            android.util.Log.w("KidGuardVpn", "dns query dropped (executor saturated)");
                        }
                        continue;
                    }
                    // Block DNS-over-TLS (853) and QUIC (UDP/443) when the
                    // parent left those toggles on; both default on.
                    if (dstPort == 853) { if (blockDoh) continue; }
                    else if ((srcPort == 443 || dstPort == 443) && blockQuic) continue;
                }
                // DNS-over-TCP/53 must not bypass the sinkhole: the parser only
                // inspects UDP queries, so unfiltered TCP resolution would let
                // every blocked domain through. This is not a parent toggle.
                if (raw.length >= 28 && (raw[9] & 0xff) == 6) {
                    int ihl0 = (raw[0] & 0x0f) * 4;
                    int dstPort0 = ((raw[ihl0 + 2] & 0xff) << 8) | (raw[ihl0 + 3] & 0xff);
                    if (dstPort0 == 53) continue;
                }
                // All other packets: pass through untouched (no interception, no logging).
                synchronized (outLock) { out.write(raw); }
                } catch (Exception e) {
                    // Per-packet failures (malformed DNS payloads, write errors)
                    // drop this packet only; the loop must never die silently
                    // while the tunnel claims filtering is active.
                    android.util.Log.w("KidGuardVpn", "packet handling failed: " + e);
                }
            }
        } catch (Exception e) {
            android.util.Log.w("KidGuardVpn", "runLoop died", e);
            KidGuardWatchPlugin.recordEvent(this, "VPN_LOOP_DIED", getPackageName(),
                    "KidGuard", "توقف نفق الفلترة بسبب خطأ داخلي", true);
            stopVpn();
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
        int total = 12 + questionLen;
        ByteBuffer b = ByteBuffer.allocate(total);
        b.put(query, 0, 2);                 // ID
        // flags: QR=1, Opcode=0, AA=0, TC=0, RD=1 | RA=1, Z=0, RCODE=3 (NXDOMAIN)
        b.put(new byte[]{ (byte)0x81, (byte)0x83 });
        b.put(new byte[]{0, 1});            // QDCOUNT = 1
        b.put(new byte[]{0, 0});            // ANCOUNT = 0
        b.put(new byte[]{0, 0});            // NSCOUNT = 0
        b.put(new byte[]{0, 0});            // ARCOUNT = 0
        b.put(query, qEnd, questionLen);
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
            // Resolve once and cache: getByName on the packet loop stalls all
            // forwarding behind a synchronous DNS lookup per SafeSearch query.
            InetAddress addr;
            if (target.equals(safeAddrHost) && safeAddrCached != null) {
                addr = safeAddrCached;
            } else {
                addr = InetAddress.getByName(target);
                safeAddrHost = target;
                safeAddrCached = addr;
            }
            byte[] ip = addr.getAddress();
            if (ip.length != 4) return null;
            int qEnd = 12;
            while (qEnd < query.length && (query[qEnd] & 0xff) != 0) qEnd += (query[qEnd] & 0xff) + 1;
            qEnd += 1;
            int questionLen = Math.max(0, Math.min(query.length - qEnd, 4));
            byte[] cname = encodeName(target);
            byte[] question = Arrays.copyOfRange(query, qEnd, qEnd + questionLen);
            // QTYPE: an AAAA query gets only the CNAME (no A record appended).
            int qtype = (qEnd + 1 < query.length)
                    ? ((query[qEnd] & 0xff) << 8) | (query[qEnd + 1] & 0xff) : 1;
            boolean includeA = qtype != 28;
            // CNAME rdata starts after header(12) + question + answer header
            // (NAME2+TYPE2+CLASS2+TTL4+RDLEN2 = 12), not +16.
            int targetOffset = 12 + questionLen + 12;
            int total = targetOffset + cname.length + (includeA ? 16 : 0);
            ByteBuffer b = ByteBuffer.allocate(total);
            b.put(query, 0, 2);                       // ID
            b.put(new byte[]{ (byte)0x81, (byte)0x80 }); // QR=1, RD=1, RA=1, NOERROR
            b.put(new byte[]{0, 1});                  // QDCOUNT
            b.put(new byte[]{0, (byte) (includeA ? 2 : 1)}); // ANCOUNT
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
            if (includeA) {
                // A answer for the SafeSearch endpoint
                int ptr = 0xc000 | targetOffset;
                b.put(new byte[]{ (byte)((ptr >>> 8) & 0xff), (byte)(ptr & 0xff) });
                b.put(new byte[]{0, 1});                  // TYPE A
                b.put(new byte[]{0, 1});                  // CLASS IN
                b.putInt(300);                            // TTL (was {0,0,0,44} via byte truncation)
                b.put(new byte[]{0, 4});
                b.put(ip);
            }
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
        // Never plain-read the encrypted store: garbage values silently disable
        // custom domains/BLOCK_INTERNET/SafeSearch with no signal.
        SharedPreferences p = prefs;
        if (p == null) return null;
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
                boolean anyDay = days == null || days.length() == 0;
                int start = w.optInt("startMinuteOfDay", 0);
                int end = w.optInt("endMinuteOfDay", 0);
                if (start == end) continue;
                if (start < end) {
                    if ((anyDay || containsInt(days, day)) && minute >= start && minute < end) return true;
                } else {
                    int prev = day == 1 ? 7 : day - 1;
                    boolean startsToday = (anyDay || containsInt(days, day)) && minute >= start;
                    boolean endsToday = (anyDay || containsInt(days, prev)) && minute < end;
                    if (startsToday || endsToday) return true;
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
        // Baseline entries stay filtered even with the web filter switch off
        // (the app's stated contract), but the per-policy entries below only
        // apply while it is on.
        String[] base = {
            "pornhub.com", "xvideos.com", "xnxx.com", "redtube.com", "youporn.com",
            "xhamster.com", "tube8.com", "spankbang.com", "brazzers.com", "porn.com",
            "sex.com", "adult.com", "livejasmin.com", "chaturbate.com", "eporner.com",
        };
        for (String s : base) set.add(s.trim().toLowerCase(Locale.ROOT));

        try {
            JSONObject policy = readPolicy();
            if (policy == null) return set;
            JSONObject wf = policy.optJSONObject("webFilter");
            if (wf == null || !wf.optBoolean("enabled", false)) return set;
            if (wf.optBoolean("blockDoh", true)) {
                String[] doh = {
                    "dns.google", "cloudflare-dns.com", "mozilla.cloudflare-dns.com",
                    "doh.opendns.com", "dns.quad9.net", "doh.cleanbrowsing.org",
                    "dns.adguard.com", "doh.libredns.gr"
                };
                for (String s : doh) set.add(s);
            }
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
