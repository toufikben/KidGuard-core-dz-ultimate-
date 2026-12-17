package com.kidguard.app;

import android.os.Handler;
import android.os.Looper;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryProductDetailsResult;
import com.android.billingclient.api.QueryPurchasesParams;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** Play Billing bridge. Entitlement decisions remain local; this plugin only
 *  surfaces Play-owned purchase state to the TS layer. */
@CapacitorPlugin(name = "KidGuardBilling")
public class KidGuardBillingPlugin extends Plugin {
    private static final String MONTHLY = "pro_monthly";
    private static final String YEARLY = "pro_yearly";
    private static final String LIFETIME = "pro_lifetime";

    private BillingClient client;

    // Single forwarding listener installed at client creation. The previous
    // per-call listener was silently dropped whenever the client already
    // existed (created earlier with a no-op listener for queries), so purchase
    // completions never reached JS and unacknowledged purchases were never
    // acknowledged on that path.
    private final PurchasesUpdatedListener forwardingListener = (billingResult, purchases) -> {
        int code = billingResult.getResponseCode();
        if (code != BillingClient.BillingResponseCode.OK || purchases == null) {
            // A cancel / error used to be swallowed here, so JS kept polling
            // restore for 12s and the purchase sheet looked hung. Tell JS
            // explicitly that the flow ended without a purchase.
            JSObject out = new JSObject();
            out.put("cancelled", true);
            out.put("code", code);
            notifyListeners("purchaseUpdated", out);
            return;
        }
        acknowledgeAll(purchases);
        notifyListeners("purchaseUpdated", snapshot(purchases));
    };

    private BillingClient client() {
        if (client == null) {
            client = BillingClient.newBuilder(getContext())
                    .setListener(forwardingListener)
                    .enablePendingPurchases(
                            PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                    .enableAutoServiceReconnection()
                    .build();
        }
        return client;
    }

    private void acknowledgeAll(List<Purchase> purchases) {
        BillingClient c = client();
        for (Purchase p : purchases) {
            if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED && !p.isAcknowledged()) {
                c.acknowledgePurchase(
                        AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(),
                        ignored -> { });
            }
        }
    }

    private void connect(BillingClient c, Runnable onConnected, PluginCall call) {
        Runnable guarded = () -> {
            try {
                onConnected.run();
            } catch (Exception e) {
                // Never let a callback exception crash the plugin thread
                // (fatal on the CapacitorPlugins handler thread).
                android.util.Log.w("KGDIAG", "billing callback failed: " + e);
                if (call != null) call.reject("Billing error: " + e.getMessage());
            }
        };
        if (c.isReady()) {
            guarded.run();
            return;
        }
        c.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    guarded.run();
                } else if (call != null) {
                    call.reject("Billing unavailable (" + result.getResponseCode() + ")");
                }
            }
            @Override
            public void onBillingServiceDisconnected() { /* next call reconnects */ }
        });
    }

    private JSObject snapshot(List<Purchase> purchases) {
        JSArray skus = new JSArray();
        long expiresAt = 0L;
        String status = "NONE";
        for (Purchase p : purchases) {
            if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
            // Acknowledged-once purchases keep autoRenewing=false. Lapsed subs
            // still arrive as PURCHASED with an expired time, so the local
            // entitlement must learn the real expiry from Play instead of
            // staying ACTIVE forever.
            if (p.isAcknowledged() && !(p.isAutoRenewing())) {
                try {
                    org.json.JSONObject o = new org.json.JSONObject(p.getOriginalJson());
                    long exp = o.optLong("expiryTime", 0L);
                    if (exp > 0 && exp < System.currentTimeMillis()) continue;
                } catch (Exception ignored) { }
            }
            for (String sku : p.getProducts()) {
                skus.put(sku);
                if (sku.equals(MONTHLY) || sku.equals(YEARLY)) {
                    try {
                        org.json.JSONObject o = new org.json.JSONObject(p.getOriginalJson());
                        // The local entitlement needs the real Play expiry,
                        // otherwise an ACTIVE subscription never demotes.
                        long exp = o.optLong("expiryTime", 0L);
                        if (exp <= 0) exp = o.optLong("expiresAt", 0L);
                        expiresAt = Math.max(expiresAt, exp);
                    } catch (Exception ignored) { /* no expiry field: active until Play removes it */ }
                }
                status = "ACTIVE";
            }
        }
        JSObject out = new JSObject();
        out.put("ownedSkus", skus);
        out.put("expiresAt", expiresAt > 0 ? expiresAt : null);
        out.put("graceUntil", null);
        out.put("status", status);
        return out;
    }

    private void queryOwned(PluginCall call) {
        BillingClient c = client();
        connect(c, () -> {
            List<Purchase> all = new ArrayList<>();
            AtomicInteger remaining = new AtomicInteger(2);
            AtomicBoolean resolved = new AtomicBoolean(false);
            // A failed query is NOT "owns nothing". Reporting status NONE on a
            // transient Play error made the JS layer demote a paying family to
            // EXPIRED until the next successful query, so any hard failure
            // rejects the call and leaves the stored entitlement untouched.
            AtomicBoolean failed = new AtomicBoolean(false);
            Runnable finish = () -> {
                if (resolved.compareAndSet(false, true)) {
                    if (failed.get()) {
                        call.reject("Billing query failed");
                        return;
                    }
                    List<Purchase> copy;
                    synchronized (all) { copy = new ArrayList<>(all); }
                    // Acknowledge here too: pending/cash purchases that complete
                    // outside the flow callback would otherwise never be acked
                    // and Play auto-refunds unacknowledged one-time products.
                    acknowledgeAll(copy);
                    call.resolve(snapshot(copy));
                }
            };
            Handler timeout = new Handler(Looper.getMainLooper());
            timeout.postDelayed(() -> {
                if (resolved.compareAndSet(false, true)) {
                    // Play never answered: never fabricate an empty ownership.
                    call.reject("Billing query timed out");
                }
            }, 6000);
            for (String type : Arrays.asList(BillingClient.ProductType.SUBS, BillingClient.ProductType.INAPP)) {
                QueryPurchasesParams params = QueryPurchasesParams.newBuilder()
                        .setProductType(type).build();
                c.queryPurchasesAsync(params, (billingResult, list) -> {
                    int code = billingResult.getResponseCode();
                    if (code == BillingClient.BillingResponseCode.OK && list != null) {
                        synchronized (all) { all.addAll(list); }
                    } else if (code != BillingClient.BillingResponseCode.OK) {
                        failed.set(true);
                    }
                    if (remaining.decrementAndGet() <= 0) {
                        timeout.removeCallbacksAndMessages(null);
                        finish.run();
                    }
                });
            }
        }, call);
    }

    private void appendProducts(JSArray arr, List<ProductDetails> detailsList) {
        if (detailsList == null) return;
        synchronized (arr) {
            for (ProductDetails d : detailsList) {
                JSObject item = new JSObject();
                item.put("productId", d.getProductId());
                item.put("title", d.getTitle());
                item.put("type", d.getProductType());
                if (d.getSubscriptionOfferDetails() != null && !d.getSubscriptionOfferDetails().isEmpty()) {
                    item.put("price", d.getSubscriptionOfferDetails().get(0).getPricingPhases()
                            .getPricingPhaseList().get(0).getFormattedPrice());
                } else if (d.getOneTimePurchaseOfferDetails() != null) {
                    item.put("price", d.getOneTimePurchaseOfferDetails().getFormattedPrice());
                }
                arr.put(item);
            }
        }
    }

    @PluginMethod
    public void getProducts(PluginCall call) {
        BillingClient c = client();
        connect(c, () -> {
            // One query per product type: mixing SUBS and INAPP in a single
            // setProductList throws IllegalArgumentException on PBL 9.
            JSArray arr = new JSArray();
            AtomicInteger remaining = new AtomicInteger(2);
            AtomicBoolean resolved = new AtomicBoolean(false);
            Runnable finish = () -> {
                if (remaining.decrementAndGet() <= 0 && resolved.compareAndSet(false, true)) {
                    JSObject out = new JSObject();
                    synchronized (arr) { out.put("products", arr); }
                    call.resolve(out);
                }
            };
            Handler timeout = new Handler(Looper.getMainLooper());
            timeout.postDelayed(() -> {
                if (resolved.compareAndSet(false, true)) {
                    JSObject out = new JSObject();
                    synchronized (arr) { out.put("products", arr); }
                    call.resolve(out);
                }
            }, 6000);
            try {
                c.queryProductDetailsAsync(
                        QueryProductDetailsParams.newBuilder().setProductList(Arrays.asList(
                                QueryProductDetailsParams.Product.newBuilder()
                                        .setProductId(MONTHLY).setProductType(BillingClient.ProductType.SUBS).build(),
                                QueryProductDetailsParams.Product.newBuilder()
                                        .setProductId(YEARLY).setProductType(BillingClient.ProductType.SUBS).build())).build(),
                        (result, queryResult) -> {
                            try {
                                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && queryResult != null) {
                                    appendProducts(arr, queryResult.getProductDetailsList());
                                }
                            } finally {
                                finish.run();
                            }
                        });
            } catch (Exception e) {
                finish.run();
            }
            try {
                c.queryProductDetailsAsync(
                        QueryProductDetailsParams.newBuilder().setProductList(Collections.singletonList(
                                QueryProductDetailsParams.Product.newBuilder()
                                        .setProductId(LIFETIME).setProductType(BillingClient.ProductType.INAPP).build())).build(),
                        (result, queryResult) -> {
                            try {
                                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && queryResult != null) {
                                    appendProducts(arr, queryResult.getProductDetailsList());
                                }
                            } finally {
                                finish.run();
                            }
                        });
            } catch (Exception e) {
                finish.run();
            }
        }, call);
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        String planId = call.getString("planId");
        if (planId == null) { call.reject("planId is required"); return; }
        BillingClient c = client();
        connect(c, () -> {
            String type = LIFETIME.equals(planId)
                    ? BillingClient.ProductType.INAPP : BillingClient.ProductType.SUBS;
            List<QueryProductDetailsParams.Product> products = Collections.singletonList(
                    QueryProductDetailsParams.Product.newBuilder()
                            .setProductId(planId).setProductType(type).build());
            c.queryProductDetailsAsync(
                    QueryProductDetailsParams.newBuilder().setProductList(products).build(),
                    (result, queryResult) -> {
                        List<ProductDetails> detailsList = queryResult != null
                                ? queryResult.getProductDetailsList() : null;
                        if (result.getResponseCode() != BillingClient.BillingResponseCode.OK
                                || detailsList == null || detailsList.isEmpty()) {
                            call.reject("Product not available: " + planId);
                            return;
                        }
                        ProductDetails d = detailsList.get(0);
                        BillingFlowParams.ProductDetailsParams.Builder params =
                                BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d);
                        if (BillingClient.ProductType.SUBS.equals(type)
                                && d.getSubscriptionOfferDetails() != null
                                && !d.getSubscriptionOfferDetails().isEmpty()) {
                            params.setOfferToken(d.getSubscriptionOfferDetails().get(0).getOfferToken());
                        }
                        BillingFlowParams flow = BillingFlowParams.newBuilder()
                                .setProductDetailsParamsList(Collections.singletonList(params.build()))
                                .build();
                        BillingResult launch = c.launchBillingFlow(getActivity(), flow);
                        JSObject out = new JSObject();
                        out.put("ok", launch.getResponseCode() == BillingClient.BillingResponseCode.OK);
                        call.resolve(out);
                    });
        }, call);
    }

    @PluginMethod
    public void restore(PluginCall call) {
        queryOwned(call);
    }

    @PluginMethod
    public void getEntitlement(PluginCall call) {
        queryOwned(call);
    }

    @Override
    protected void handleOnDestroy() {
        // Ending the connection releases the Play service binder; without this
        // every Activity recreate leaked a connection and Play's own reconnect
        // logic accumulated listeners.
        try {
            if (client != null) client.endConnection();
        } catch (Throwable ignored) { }
        client = null;
        super.handleOnDestroy();
    }
}
