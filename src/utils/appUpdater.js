import { Alert, NativeModules, Platform } from 'react-native';
import * as Application from 'expo-application';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';

const { MessageStore } = NativeModules;

const DEFAULT_BACKEND_ORIGIN = 'https://system-task-b6ra.onrender.com';
const EXPECTED_PACKAGE_ID = 'com.edu.whatsappinterceptor';

async function resolveVersionJsonUrl() {
  try {
    if (MessageStore?.getApiUrl) {
      const raw = (await MessageStore.getApiUrl()) || '';
      const cleaned = raw.trim().replace(/\/+$/, '').replace(/\/api\/webhooks\/whatsapp\/sync$/i, '');
      if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
        return `${cleaned}/api/app/version`;
      }
    }
  } catch {}
  return `${DEFAULT_BACKEND_ORIGIN}/api/app/version`;
}

export function getInstalledVersionInfo() {
  return {
    versionCode: Number(Application.nativeBuildVersion || 0),
    versionName: Application.nativeApplicationVersion || '1.0.0',
    applicationId: Application.applicationId || EXPECTED_PACKAGE_ID,
  };
}

export async function checkForAppUpdates({ isManual = false } = {}) {
  if (Platform.OS !== 'android') {
    return { updateAvailable: false };
  }

  const installed = getInstalledVersionInfo();

  // Skip automatic checks when running inside Expo Go
  if (!MessageStore || installed.applicationId !== EXPECTED_PACKAGE_ID) {
    if (isManual) {
      Alert.alert(
        'Not Available in Expo Go',
        'In-app APK updates only work when running the built Android APK.'
      );
    }
    return { updateAvailable: false, installed };
  }

  try {
    const versionUrl = await resolveVersionJsonUrl();
    const response = await fetch(`${versionUrl}?t=${Date.now()}`, {
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const remote = await response.json();
    const remoteCode = Number(remote?.versionCode || 0);
    const updateAvailable = remoteCode > installed.versionCode && Boolean(remote?.apkUrl);

    if (!updateAvailable && isManual) {
      Alert.alert(
        'Up to Date',
        `You already have the latest version (v${installed.versionName} • Build ${installed.versionCode}).`
      );
    }

    return {
      updateAvailable,
      installed,
      remote,
    };
  } catch (error) {
    if (isManual) {
      Alert.alert(
        'Update Check Failed',
        error?.message || 'Could not reach GitHub to check for updates.'
      );
    }
    return { updateAvailable: false, installed, error };
  }
}

export async function canInstallApkUpdates() {
  if (Platform.OS !== 'android') return false;
  try {
    if (MessageStore?.canInstallPackages) {
      return Boolean(await MessageStore.canInstallPackages());
    }
  } catch {
    // Fall back to true so OS installer prompt handles it if module method is missing
  }
  return true;
}

export async function openUnknownAppSourcesSettings() {
  try {
    if (MessageStore?.openInstallUnknownAppsSettings) {
      await MessageStore.openInstallUnknownAppsSettings();
      return;
    }
    const pkg = Application.applicationId || EXPECTED_PACKAGE_ID;
    await IntentLauncher.startActivityAsync('android.settings.MANAGE_UNKNOWN_APP_SOURCES', {
      data: `package:${pkg}`,
    });
  } catch (error) {
    Alert.alert('Settings Error', 'Please enable "Install unknown apps" manually in Android Settings.');
  }
}

export async function downloadAndInstallUpdate(apkUrl, onProgress) {
  const allowed = await canInstallApkUpdates();
  if (!allowed) {
    return { status: 'needs_permission' };
  }

  const localApkUri = `${FileSystem.cacheDirectory}update.apk`;

  try {
    await FileSystem.deleteAsync(localApkUri, { idempotent: true });
  } catch {
    // Ignore cleanup failures
  }

  const downloadResumable = FileSystem.createDownloadResumable(
    apkUrl,
    localApkUri,
    {},
    (progressData) => {
      const { totalBytesWritten, totalBytesExpectedToWrite } = progressData;
      if (onProgress) {
        if (totalBytesExpectedToWrite > 0) {
          const pct = Math.min(100, Math.round((totalBytesWritten / totalBytesExpectedToWrite) * 100));
          onProgress(pct);
        } else {
          onProgress(null);
        }
      }
    }
  );

  const result = await downloadResumable.downloadAsync();
  if (!result || (result.status !== 200 && result.status !== 206)) {
    throw new Error(`APK download failed (HTTP ${result?.status ?? 'unknown'})`);
  }

  const contentUri = await FileSystem.getContentUriAsync(result.uri);

  // FLAG_GRANT_READ_URI_PERMISSION (1) | FLAG_ACTIVITY_NEW_TASK (268435456)
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 1 | 268435456,
    type: 'application/vnd.android.package-archive',
  });

  return { status: 'launched' };
}
