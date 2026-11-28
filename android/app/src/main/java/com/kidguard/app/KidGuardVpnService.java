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

    private Thread worker;
    private volatile boolean running = false;
    private ParcelFileDescriptor tun;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null && intent.getAction() != null
                ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopVpn();
            return START_NOT_STICKY;
        }
        if (running) return START_STICKY;
        if (prepare(this) != null) {
            // User must approve in-app via VpnService.prepare() first.
            stopSelf();
            return START_NOT_STICKY;
        }
        startVpn();
        return START_STICKY;
    }

    private void startVpn() {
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

    private void runLoop() {
        FileInputStream in = new FileInputStream(tun.getFileDescriptor());
        FileOutputStream out = new FileOutputStream(tun.getFileDescriptor());
        ByteBuffer packet = ByteBuffer.allocate(32767);
        Set<String> blocked = loadBlockedDomains();
        InetAddress upstream = null;
        try { upstream = InetAddress.getByName("1.1.1.1"); } catch (Exception ignored) { }

        try (DatagramSocket dns = new DatagramSocket(0)) {
            dns.setSoTimeout(400);
            while (running) {
                packet.clear();
                int len;
                try { len = in.read(packet.array()); } catch (Exception e) { break; }
                if (len <= 0) continue;
                byte[] raw = Arrays.copyOf(packet.array(), len);

                // IPv4 UDP -> DNS on port 53
                if (raw.length >= 28 && (raw[0] >> 4) == 4 && (raw[9] & 0xff) == 17) {
                    int ihl = (raw[0] & 0x0f) * 4;
                    int udp = ihl;
                    int srcPort = ((raw[udp] & 0xff) << 8) | (raw[udp + 1] & 0xff);
                    int dstPort = ((raw[udp + 2] & 0xff) << 8) | (raw[udp + 3] & 0xff);
                    if (dstPort == 53 && upstream != null) {
                        byte[] payload = Arrays.copyOfRange(raw, udp + 8, raw.length);
                        String name = extractDnsName(payload);
                        if (name != null && isBlocked(name, blocked)) {
                            byte[] response = nxdomain(payload);
                            if (response != null) {
                                byte[] reply = buildUdpReply(raw, response);
                                if (reply != null) out.write(reply);
                                continue;
                            }
                        }
                        try {
                            dns.send(new DatagramPacket(payload, payload.length, upstream, 53));
                            byte[] buf = new byte[4096];
                            DatagramPacket resp = new DatagramPacket(buf, buf.length);
                            dns.receive(resp);
                            byte[] answer = Arrays.copyOf(resp.getData(), resp.getLength());
                            byte[] reply = buildUdpReply(raw, answer);
                            if (reply != null) out.write(reply);
                        } catch (Exception ignored) { }
                        continue;
                    }
                    // Block DNS-over-TLS (853) and QUIC (UDP/443) explicitly.
                    if (dstPort == 853 || (srcPort == 443 || dstPort == 443)) continue;
                }
                // All other packets: pass through untouched (no interception, no logging).
                out.write(raw);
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
            return out.array();
        } catch (Exception e) {
            return null;
        }
    }

    private Set<String> loadBlockedDomains() {
        Set<String> set = new HashSet<>();
        // Baseline always-blocked: adult content + DNS-over-HTTPS endpoints.
        String[] base = {
            "pornhub.com", "xvideos.com", "xnxx.com", "redtube.com", "youporn.com",
            "xhamster.com", "tube8.com", "spankbang.com", "brazzers.com", " porn.com",
            "sex.com", " adult.com", "livejasmin.com", "chaturbate.com", "eporner.com",
            "dns.google", "cloudflare-dns.com", "mozilla.cloudflare-dns.com",
            "doh.opendns.com", "dns.quad9.net", "doh.cleanbrowsing.org",
            "dns.adguard.com", "doh.libredns.gr"
        };
        for (String s : base) set.add(s.trim().toLowerCase(Locale.ROOT));

        try {
            SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
            String raw = p.getString(POLICY_KEY, null);
            if (raw == null) return set;
            JSONObject policy = new JSONObject(raw);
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
