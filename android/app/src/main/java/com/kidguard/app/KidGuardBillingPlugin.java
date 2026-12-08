package com.kidguard.app;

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
import java.util.List;

/** Play Billing bridge. Entitlement decisions remain local; this plugin only
 *  surfaces Play-owned purchase state to the TS layer. */
@CapacitorPlugin(name = "KidGuardBilling")
public class KidGuardBillingPlugin extends Plugin {
    private static final String MONTHLY = "pro_monthly";
    private static final String YEARLY = "pro_yearly";
    private static final String LIFETIME = "pro_lifetime";

    private BillingClient client;

    private BillingClient client(PurchasesUpdatedListener listener) {
        if (client == null) {
            client = BillingClient.newBuilder(getContext())
                    .setListener(listener != null ? listener : (billingResult, purchases) -> { })
                    .enablePendingPurchases(
                            PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                    .enableAutoServiceReconnection()
                    .build();
        }
        return client;
    }

    private void connect(BillingClient c, Runnable onConnected) {
        if (c.isReady()) {
            onConnected.run();
            return;
        }
        c.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) onConnected.run();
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
            for (String sku : p.getProducts()) {
                skus.put(sku);
                if (sku.equals(MONTHLY) || sku.equals(YEARLY)) {
                    try {
                        expiresAt = Math.max(expiresAt,
                                new org.json.JSONObject(p.getOriginalJson()).optLong("expiryTime", 0L));
                    } catch (Exception ignored) { /* no expiry field: treat as active until Play says otherwise */ }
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
        BillingClient c = client(null);
        connect(c, () -> {
            List<Purchase> all = new ArrayList<>();
            java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(2);
            for (String type : Arrays.asList(BillingClient.ProductType.SUBS, BillingClient.ProductType.INAPP)) {
                QueryPurchasesParams params = QueryPurchasesParams.newBuilder()
                        .setProductType(type).build();
                c.queryPurchasesAsync(params, (billingResult, list) -> {
                    if (billingResult.getResponseCode() == BillingClient.BillingResponseCode.OK && list != null) {
                        synchronized (all) { all.addAll(list); }
                    }
                    latch.countDown();
                });
            }
            try {
                latch.await(5, java.util.concurrent.TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            synchronized (all) { call.resolve(snapshot(all)); }
        });
    }

    @PluginMethod
    public void getProducts(PluginCall call) {
        BillingClient c = client(null);
        connect(c, () -> {
            List<QueryProductDetailsParams.Product> products = Arrays.asList(
                    QueryProductDetailsParams.Product.newBuilder()
                            .setProductId(MONTHLY).setProductType(BillingClient.ProductType.SUBS).build(),
                    QueryProductDetailsParams.Product.newBuilder()
                            .setProductId(YEARLY).setProductType(BillingClient.ProductType.SUBS).build(),
                    QueryProductDetailsParams.Product.newBuilder()
                            .setProductId(LIFETIME).setProductType(BillingClient.ProductType.INAPP).build());
            c.queryProductDetailsAsync(
                    QueryProductDetailsParams.newBuilder().setProductList(products).build(),
                    (result, queryResult) -> {
                        JSArray arr = new JSArray();
                        List<ProductDetails> detailsList = queryResult != null
                                ? queryResult.getProductDetailsList() : null;
                        if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && detailsList != null) {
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
                        JSObject out = new JSObject();
                        out.put("products", arr);
                        call.resolve(out);
                    });
        });
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        String planId = call.getString("planId");
        if (planId == null) { call.reject("planId is required"); return; }
        final BillingClient[] holder = new BillingClient[1];
        BillingClient c = client((billingResult, purchases) -> {
            if (billingResult.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) {
                for (Purchase p : purchases) {
                    if (!p.isAcknowledged() && holder[0] != null) {
                        holder[0].acknowledgePurchase(
                                AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(),
                                ignored -> { });
                    }
                }
                notifyListeners("purchaseUpdated", snapshot(purchases));
            }
        });
        holder[0] = c;
        connect(c, () -> {
            String type = LIFETIME.equals(planId)
                    ? BillingClient.ProductType.INAPP : BillingClient.ProductType.SUBS;
            List<QueryProductDetailsParams.Product> products = java.util.Collections.singletonList(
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
                                .setProductDetailsParamsList(java.util.Collections.singletonList(params.build()))
                                .build();
                        BillingResult launch = c.launchBillingFlow(getActivity(), flow);
                        JSObject out = new JSObject();
                        out.put("ok", launch.getResponseCode() == BillingClient.BillingResponseCode.OK);
                        call.resolve(out);
                    });
        });
    }

    @PluginMethod
    public void restore(PluginCall call) {
        queryOwned(call);
    }

    @PluginMethod
    public void getEntitlement(PluginCall call) {
        queryOwned(call);
    }
}
