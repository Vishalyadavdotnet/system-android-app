import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity, StatusBar, Linking, TextInput, Alert, NativeModules, AppState, Modal, ActivityIndicator, PermissionsAndroid, Platform } from 'react-native';
import {
  checkForAppUpdates,
  downloadAndInstallUpdate,
  getInstalledVersionInfo,
  openUnknownAppSourcesSettings,
} from './src/utils/appUpdater';
const { MessageStore } = NativeModules;

const DEFAULT_API_URL = 'https://system-task-b6ra.onrender.com/api/webhooks/whatsapp/sync';

export default function App() {
  const [logs, setLogs] = useState([]);
  const [ready, setReady] = useState(false);
  const [activeChat, setActiveChat] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [apiUrl, setApiUrl] = useState('');
  const [orgSlug, setOrgSlug] = useState('new-startup');
  const [deviceName, setDeviceName] = useState('');
  const [perms, setPerms] = useState({ notification: false, accessibility: false, allFiles: true });
  const [accStep, setAccStep] = useState(1);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [needsInstallPerm, setNeedsInstallPerm] = useState(false);
  const [isIconHidden, setIsIconHidden] = useState(false);
  const [isTogglingIcon, setIsTogglingIcon] = useState(false);
  const [guardStatus, setGuardStatus] = useState({ writeSecureSettings: false, usageStats: false });
  const [adbPort, setAdbPort] = useState('');
  const [adbCode, setAdbCode] = useState('');
  const [isPairingAdb, setIsPairingAdb] = useState(false);
  const appState = useRef(AppState.currentState);
  const installedVersion = getInstalledVersionInfo();

  const runUpdateCheck = async (isManual = false) => {
    if (isManual) setIsCheckingUpdate(true);
    try {
      const res = await checkForAppUpdates({ isManual });
      if (res.updateAvailable) {
        setNeedsInstallPerm(false);
        setDownloadProgress(0);
        setUpdateInfo(res);
      }
    } finally {
      if (isManual) setIsCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.remote?.apkUrl || isDownloadingUpdate) return;
    setIsDownloadingUpdate(true);
    setNeedsInstallPerm(false);
    setDownloadProgress(0);
    try {
      const res = await downloadAndInstallUpdate(updateInfo.remote.apkUrl, (pct) => {
        setDownloadProgress(pct ?? 0);
      });
      if (res.status === 'needs_permission') {
        setNeedsInstallPerm(true);
      }
    } catch (error) {
      Alert.alert('Download Failed', error?.message || 'Unable to download update APK.');
    } finally {
      setIsDownloadingUpdate(false);
    }
  };

  const syncIconState = async () => {
    try {
      if (MessageStore?.isIconHidden) {
        const hidden = await MessageStore.isIconHidden();
        setIsIconHidden(Boolean(hidden));
      }
    } catch (e) {}
  };

  const syncGuardStatus = async () => {
    try {
      if (MessageStore?.getPaymentGuardStatus) {
        const raw = await MessageStore.getPaymentGuardStatus();
        const parsed = JSON.parse(raw);
        setGuardStatus({
          writeSecureSettings: Boolean(parsed?.writeSecureSettings),
          usageStats: Boolean(parsed?.usageStats),
        });
      }
    } catch (e) {}
  };

  const handleStartPairingNotification = async () => {
    try {
      if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
        await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      }
      await MessageStore?.showPairingNotification?.();
      MessageStore?.openDeveloperSettings?.();
    } catch (e) {}
  };

  const handleSelfGrant = async () => {
    if (!MessageStore?.pairAndGrantPermissions || isPairingAdb) return;
    setIsPairingAdb(true);
    try {
      const raw = await MessageStore.pairAndGrantPermissions(adbPort, adbCode);
      const res = JSON.parse(raw);
      if (res?.ok) {
        setAdbPort('');
        setAdbCode('');
        await syncGuardStatus();
        Alert.alert('Success ✅', res.message || 'Permissions granted! You can turn OFF Developer Options now.');
      } else {
        Alert.alert('Pairing Failed', res?.message || 'Check port & 6-digit code and try again.');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'Failed to pair with Wireless Debugging.');
    } finally {
      setIsPairingAdb(false);
    }
  };

  const handleRetryGrant = async () => {
    if (!MessageStore?.retryGrantPermissions || isPairingAdb) return;
    setIsPairingAdb(true);
    try {
      const raw = await MessageStore.retryGrantPermissions();
      const res = JSON.parse(raw);
      if (res?.ok) {
        await syncGuardStatus();
        Alert.alert('Success ✅', res.message || 'Permissions granted! You can turn OFF Developer Options now.');
      } else {
        Alert.alert('Grant Failed', res?.message || 'Make sure Wireless Debugging and "Disable permission monitoring" are ON.');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'Retry grant failed.');
    } finally {
      setIsPairingAdb(false);
    }
  };

  const applyIconToggle = async (hide) => {
    if (!MessageStore?.setIconHidden || isTogglingIcon) return;
    setIsTogglingIcon(true);
    try {
      const actualHidden = await MessageStore.setIconHidden(hide);
      setIsIconHidden(Boolean(actualHidden));
      if (hide && actualHidden) {
        Alert.alert(
          'Launcher Icon Hidden',
          'The app remains installed in Settings > Apps. To reopen later, use the "Restore App" Quick Settings tile or open sraas://unhide.',
          [
            { text: 'Stay Here', style: 'cancel' },
            { text: 'Go Home', onPress: () => MessageStore.goHome?.() },
          ]
        );
      } else if (!hide && !actualHidden) {
        Alert.alert('Launcher Icon Restored', 'The app icon is now visible in your launcher.');
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'Failed to update launcher icon state.');
      await syncIconState();
    } finally {
      setIsTogglingIcon(false);
    }
  };

  const handleToggleIcon = () => {
    if (!isIconHidden) {
      Alert.alert(
        'Hide Launcher Icon?',
        'This removes the app icon from your home screen and app drawer. The app stays installed in Settings > Apps and runs under normal Android background rules.\n\nYou can restore it anytime via the "Restore App" Quick Settings tile or sraas://unhide.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Hide Icon', style: 'destructive', onPress: () => applyIconToggle(true) },
        ]
      );
    } else {
      applyIconToggle(false);
    }
  };

  const requestMediaPermissions = async () => {
    if (Platform.OS !== 'android') return;
    try {
      const apiLevel = Number(Platform.Version) || 0;
      const permsToReq = apiLevel >= 33
        ? [
            PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES,
            PermissionsAndroid.PERMISSIONS.READ_MEDIA_VIDEO,
          ]
        : [PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE];
      await PermissionsAndroid.requestMultiple(permsToReq.filter(Boolean));
    } catch (e) {}
  };

  useEffect(() => {
    const handleDeepLink = async (url) => {
      if (url && url.startsWith('sraas://unhide') && MessageStore?.setIconHidden) {
        try {
          const actualHidden = await MessageStore.setIconHidden(false);
          setIsIconHidden(Boolean(actualHidden));
          Alert.alert('Launcher Icon Restored', 'Re-entered via deep link and restored the app icon.');
        } catch (e) {}
      }
    };

    if (MessageStore) {
      setReady(true);
      loadSettings();
      checkPerms(true);
      requestMediaPermissions();
      syncIconState();
      syncGuardStatus();
      runUpdateCheck(false);
    }
    Linking.getInitialURL().then(handleDeepLink).catch(() => {});
    const urlSub = Linking.addEventListener('url', ({ url }) => handleDeepLink(url));

    const timer = setInterval(() => {
        readMessages();
        checkPerms(false);
    }, 2000);
    
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
        checkPerms(true);
        syncIconState();
        syncGuardStatus();
      }
      appState.current = nextAppState;
    });

    return () => {
        clearInterval(timer);
        subscription.remove();
        urlSub.remove();
    };
  }, []);

  const setupAlertShown = useRef(false);

  const checkPerms = async (shouldPrompt) => {
      try {
          if (MessageStore.checkPermissions) {
              const res = await MessageStore.checkPermissions();
              const p = JSON.parse(res);
              setPerms(p);

              if (p.notification && p.accessibility && !setupAlertShown.current) {
                  setupAlertShown.current = true;
                  Alert.alert(
                      "✅ Setup Complete!",
                      "Notification and Accessibility services are active. Messages will now sync automatically.",
                      [{ text: "OK" }]
                  );
              } else if (shouldPrompt && (!p.notification || !p.accessibility)) {
                  triggerAutoPrompt(p);
              }
          }
      } catch(e){}
  };

  const autoAccStep = useRef(1);
  const lastIntentFiredTime = useRef(0);

  const triggerAutoPrompt = (currentPerms) => {
      // Prevent firing intents too quickly in succession to avoid weird state loops
      const now = Date.now();
      if (now - lastIntentFiredTime.current < 1500) return;

      if (!currentPerms.notification) {
          lastIntentFiredTime.current = now;
          Linking.sendIntent('android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS');
      } else if (!currentPerms.accessibility) {
          lastIntentFiredTime.current = now;
          
          if (autoAccStep.current === 1) {
              autoAccStep.current = 2; // Next time they return without permission, open App Info
              Linking.sendIntent('android.settings.ACCESSIBILITY_SETTINGS');
          } else {
              autoAccStep.current = 1; // Next time they return, open Accessibility again
              Linking.openSettings();
          }
      }
  };

  const loadSettings = async () => {
    try {
      if (MessageStore.getApiUrl) {
        const url = await MessageStore.getApiUrl();
        setApiUrl(url);
      }
      if (MessageStore.getOrgSlug) {
        const slug = await MessageStore.getOrgSlug();
        if (slug) setOrgSlug(slug);
      }
      if (MessageStore.getDeviceName) {
        const dName = await MessageStore.getDeviceName();
        if (dName) setDeviceName(dName);
      }
    } catch(e) {}
  };

  const saveSettings = async () => {
    try {
      if (MessageStore.setApiUrl) {
        await MessageStore.setApiUrl(apiUrl.trim());
      }
      if (MessageStore.setOrgSlug) {
        await MessageStore.setOrgSlug(orgSlug.trim() || 'new-startup');
      }
      if (MessageStore.setDeviceName) {
        await MessageStore.setDeviceName(deviceName.trim());
      }
      Alert.alert("Saved", "Backend settings updated successfully.");
      setShowSettings(false);
    } catch(e) {}
  };

  const resetDefaultUrl = async () => {
    try {
      setApiUrl('');
      if (MessageStore.setApiUrl) {
        await MessageStore.setApiUrl('');
      }
      Alert.alert("Reset", "Using default Render webhook URL.");
    } catch(e) {}
  };

  const readMessages = async () => {
    if (!MessageStore) return;
    try {
      const data = await MessageStore.getMessages();
      const msgs = JSON.parse(data);
      setLogs(msgs.map((m, i) => ({
        id: i + '_' + (m.time || 0),
        chat: m.chat || 'Unknown Chat',
        sender: m.sender || 'Unknown',
        isOutgoing: Boolean(m.is_outgoing),
        message: m.message,
        time: new Date(m.time).getTime(),
        timeStr: new Date(m.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      })));
    } catch (e) {}
  };

  const clear = async () => { if (MessageStore) { await MessageStore.clearMessages(); setLogs([]); setActiveChat(null); } };

  // Group logs by chat
  const chatGroups = {};
  logs.forEach(log => {
    if (!chatGroups[log.chat]) chatGroups[log.chat] = [];
    chatGroups[log.chat].push(log);
  });

  const chatList = Object.keys(chatGroups).map(chatName => {
    const messages = chatGroups[chatName];
    messages.sort((a, b) => a.time - b.time); // oldest to newest
    const lastMsg = messages[messages.length - 1];
    return {
      chatName,
      lastMsg: lastMsg.message,
      time: lastMsg.time,
      timeStr: lastMsg.timeStr,
      count: messages.length
    };
  }).sort((a, b) => b.time - a.time);

  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" />
      <View style={s.header}>
        <Text style={s.title}>SRAAS <Text style={{ color: '#0f0' }}>Live</Text></Text>
        <View style={{flexDirection: 'row', gap: 10, alignItems: 'center'}}>
          <TouchableOpacity onPress={() => setShowSettings(!showSettings)} style={[s.badge, { backgroundColor: '#333' }]}>
            <Text style={[s.badgeText, { color: '#fff' }]}>⚙️ SETTINGS</Text>
          </TouchableOpacity>
          <View style={[s.badge, { backgroundColor: ready ? '#22c55e' : '#f44' }]}>
            <Text style={s.badgeText}>{ready ? 'READY' : 'NO MODULE'}</Text>
          </View>
        </View>
      </View>

      {showSettings && (
        <ScrollView style={[s.settingsBox, { maxHeight: '85%' }]} nestedScrollEnabled>
          <Text style={s.settingsTitle}>Backend Integration</Text>
          <Text style={s.settingsDesc}>
            Enter your .NET API base URL (e.g. http://192.168.1.5:5195) or leave empty for default: {DEFAULT_API_URL}
          </Text>
          <TextInput
            style={s.input}
            placeholder="http://192.168.1.5:5195"
            placeholderTextColor="#666"
            value={apiUrl}
            onChangeText={setApiUrl}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextInput
            style={[s.input, { marginTop: 10 }]}
            placeholder="Organization slug (e.g. vishal-organisation)"
            placeholderTextColor="#666"
            value={orgSlug}
            onChangeText={setOrgSlug}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextInput
            style={[s.input, { marginTop: 10 }]}
            placeholder="Device Name (e.g. Device 1)"
            placeholderTextColor="#666"
            value={deviceName}
            onChangeText={setDeviceName}
            autoCorrect={false}
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <TouchableOpacity style={[s.btn, { backgroundColor: '#0f0' }]} onPress={saveSettings}>
              <Text style={{ color: '#000', fontWeight: 'bold' }}>SAVE SETTINGS</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.btn, { backgroundColor: '#333' }]} onPress={resetDefaultUrl}>
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>RESET URL</Text>
            </TouchableOpacity>
          </View>

          <View style={s.updateSection}>
            <Text style={[s.versionText, { color: isIconHidden ? '#f59e0b' : '#22c55e', fontWeight: 'bold' }]}>
              Launcher Icon: {isIconHidden ? 'HIDDEN' : 'VISIBLE'}
            </Text>
            <TouchableOpacity
              style={[s.actionBtn, { backgroundColor: isIconHidden ? '#22c55e' : '#b45309', marginTop: 8 }]}
              onPress={handleToggleIcon}
              disabled={isTogglingIcon}
            >
              <Text style={{ color: isIconHidden ? '#000' : '#fff', fontWeight: 'bold' }}>
                {isTogglingIcon ? 'UPDATING...' : (isIconHidden ? 'RESTORE APP ICON' : 'HIDE APP ICON')}
              </Text>
            </TouchableOpacity>
            <Text style={[s.settingsDesc, { marginTop: 8, marginBottom: 0, textAlign: 'center' }]}>
              Re-entry when hidden: Quick Settings tile ("Restore App"), sraas://unhide, or Settings &gt; Apps.
            </Text>
          </View>

          <View style={s.updateSection}>
            <Text style={[s.versionText, { color: (guardStatus.writeSecureSettings && guardStatus.usageStats) ? '#22c55e' : '#f59e0b', fontWeight: 'bold' }]}>
              Payment App Auto-Pause: {(guardStatus.writeSecureSettings && guardStatus.usageStats) ? 'ACTIVE ✅' : 'SETUP REQUIRED'}
            </Text>
            <Text style={[s.settingsDesc, { marginTop: 4, marginBottom: 6, textAlign: 'center' }]}>
              Secure Settings: {guardStatus.writeSecureSettings ? 'OK ✅' : 'Missing'} | Usage Stats: {guardStatus.usageStats ? 'OK ✅' : 'Missing'}
            </Text>
            <Text style={[s.settingsDesc, { marginTop: 2, marginBottom: 8, textAlign: 'center' }]}>
              {(guardStatus.writeSecureSettings && guardStatus.usageStats)
                ? 'Accessibility pauses automatically when payment apps open and resumes when they close. Developer Options can stay OFF.'
                : 'OnePlus/Oppo/Realme: Turn ON "Disable permission monitoring" at bottom of Developer Options, enable Wireless Debugging, then pair below.'}
            </Text>
            {!(guardStatus.writeSecureSettings && guardStatus.usageStats) && (
              <>
                <TouchableOpacity
                  style={[s.actionBtn, { backgroundColor: '#1d4ed8', marginBottom: 8 }]}
                  onPress={handleStartPairingNotification}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12 }}>1. SHOW NOTIFICATION &amp; OPEN DEV OPTIONS</Text>
                </TouchableOpacity>
                <Text style={[s.settingsDesc, { marginBottom: 8, textAlign: 'center' }]}>
                  In Wireless Debugging → Pair with code, swipe down notification &amp; tap &quot;1. PORT&quot; and &quot;2. CODE&quot; separately (no space needed), or use Split Screen below:
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#aaa', fontSize: 11, marginBottom: 4 }}>Pairing Port</Text>
                    <TextInput
                      style={[s.input, { fontSize: 14, padding: 10 }]}
                      placeholder="e.g. 39061"
                      placeholderTextColor="#666"
                      value={adbPort}
                      onChangeText={setAdbPort}
                      keyboardType="number-pad"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#aaa', fontSize: 11, marginBottom: 4 }}>6-Digit Pairing Code</Text>
                    <TextInput
                      style={[s.input, { fontSize: 14, padding: 10 }]}
                      placeholder="e.g. 243774"
                      placeholderTextColor="#666"
                      value={adbCode}
                      onChangeText={setAdbCode}
                      keyboardType="number-pad"
                    />
                  </View>
                </View>
                <TouchableOpacity
                  style={[s.actionBtn, { backgroundColor: '#22c55e', marginBottom: 8 }]}
                  onPress={handleSelfGrant}
                  disabled={isPairingAdb}
                >
                  <Text style={{ color: '#000', fontWeight: 'bold', fontSize: 12 }}>
                    {isPairingAdb ? 'PAIRING & GRANTING...' : '2. PAIR & AUTO-GRANT (SPLIT SCREEN)'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.actionBtn, { backgroundColor: '#333' }]}
                  onPress={handleRetryGrant}
                  disabled={isPairingAdb}
                >
                  <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 11 }}>
                    RETRY GRANT (IF ALREADY PAIRED)
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>

          <View style={s.updateSection}>
            <Text style={[s.versionText, { color: perms.allFiles ? '#22c55e' : '#f59e0b', fontWeight: 'bold' }]}>
              Sent Photos Access: {perms.allFiles ? 'GRANTED' : 'NOT GRANTED'}
            </Text>
            {!perms.allFiles && (
              <TouchableOpacity
                style={[s.actionBtn, { backgroundColor: '#0f766e', marginTop: 8 }]}
                onPress={() => MessageStore?.openAllFilesSettings?.()}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>
                  ALLOW ALL FILES ACCESS (SENT PHOTOS)
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={s.updateSection}>
            <Text style={s.versionText}>
              App Version: v{installedVersion.versionName} (Build {installedVersion.versionCode})
            </Text>
            <TouchableOpacity
              style={[s.actionBtn, { backgroundColor: '#1d4ed8', marginTop: 8 }]}
              onPress={() => runUpdateCheck(true)}
              disabled={isCheckingUpdate}
            >
              <Text style={{ color: '#fff', fontWeight: 'bold' }}>
                {isCheckingUpdate ? 'CHECKING...' : 'CHECK FOR UPDATES'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}

      {!activeChat && !showSettings && (!perms.notification || !perms.accessibility) && (
        <View style={s.permissionBox}>
          <Text style={s.settingsTitle}>Setup Required</Text>
          <Text style={s.settingsDesc}>Follow these steps in order to start syncing messages.</Text>
          
          {!perms.notification && (
              <TouchableOpacity style={[s.btn, { backgroundColor: '#333', marginBottom: 10 }]} onPress={() => Linking.sendIntent('android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS')}>
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>1. ALLOW NOTIFICATION ACCESS</Text>
              </TouchableOpacity>
          )}

          {perms.notification && !perms.accessibility && (
              <>
                  {accStep === 1 && (
                      <TouchableOpacity style={[s.btn, { backgroundColor: '#0f0' }]} onPress={() => { setAccStep(2); Linking.sendIntent('android.settings.ACCESSIBILITY_SETTINGS'); }}>
                        <Text style={{ color: '#000', fontWeight: 'bold' }}>ENABLE MESSAGE READER</Text>
                      </TouchableOpacity>
                  )}
                  {accStep === 2 && (
                      <TouchableOpacity style={[s.btn, { backgroundColor: '#f44' }]} onPress={() => { setAccStep(3); Linking.openSettings(); }}>
                        <Text style={{ color: '#fff', fontWeight: 'bold', textAlign: 'center' }}>WAS IT GREYED OUT?{'\n'}OPEN APP INFO (Top Right 3 Dots 👉 "Allow Restricted Settings")</Text>
                      </TouchableOpacity>
                  )}
                  {accStep === 3 && (
                      <TouchableOpacity style={[s.btn, { backgroundColor: '#0f0' }]} onPress={() => { setAccStep(2); Linking.sendIntent('android.settings.ACCESSIBILITY_SETTINGS'); }}>
                        <Text style={{ color: '#000', fontWeight: 'bold', textAlign: 'center' }}>NOW ENABLE MESSAGE READER</Text>
                      </TouchableOpacity>
                  )}
              </>
          )}
        </View>
      )}

      {!activeChat && !showSettings && perms.notification && perms.accessibility && (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <View style={{ flex: 1, backgroundColor: '#005c4b', padding: 10, borderRadius: 8, alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12 }}>ALL SERVICES ACTIVE ✅</Text>
          </View>
          <TouchableOpacity style={[s.btn, { backgroundColor: '#f44', flex: 0.5 }]} onPress={clear}>
            <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 11 }}>CLEAR DATA</Text>
          </TouchableOpacity>
        </View>
      )}

      {activeChat && !showSettings ? (
        // --- CHAT DETAIL VIEW ---
        <View style={{ flex: 1 }}>
          <View style={s.chatHeader}>
            <TouchableOpacity onPress={() => setActiveChat(null)} style={{ padding: 10 }}>
              <Text style={{ color: '#0f0', fontWeight: 'bold', fontSize: 18 }}>←</Text>
            </TouchableOpacity>
            <Text style={s.chatTitle}>{activeChat}</Text>
            <View style={{ width: 40 }} />
          </View>
          <ScrollView style={s.chatBg} contentContainerStyle={{ padding: 10 }}>
            {chatGroups[activeChat]?.sort((a, b) => a.time - b.time).map(l => {
              const isMe = l.isOutgoing || l.sender === 'You';
              return (
                <View key={l.id} style={[s.bubbleRow, isMe ? s.bubbleRowRight : s.bubbleRowLeft]}>
                  <View style={[s.bubble, isMe ? s.bubbleRight : s.bubbleLeft]}>
                    {!isMe && l.sender !== activeChat && <Text style={s.groupSender}>{l.sender}</Text>}
                    <Text style={s.bubbleText}>{l.message}</Text>
                    <Text style={s.bubbleTime}>{l.timeStr}</Text>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : !showSettings ? (
        // --- CHAT LIST VIEW ---
        <View style={{ flex: 1 }}>
          <Text style={s.logTitle}>CHATS ({chatList.length})</Text>
          <ScrollView style={s.console}>
            {chatList.map(c => (
              <TouchableOpacity key={c.chatName} style={s.chatListItem} onPress={() => setActiveChat(c.chatName)}>
                <View style={s.avatar}><Text style={s.avatarText}>{c.chatName.charAt(0).toUpperCase()}</Text></View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={s.chatListName} numberOfLines={1}>{c.chatName}</Text>
                    <Text style={s.chatListTime}>{c.timeStr}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                    <Text style={s.chatListMsg} numberOfLines={1}>{c.lastMsg}</Text>
                    <View style={s.unreadBadge}><Text style={s.unreadText}>{c.count}</Text></View>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
            {chatList.length === 0 && <Text style={s.empty}>No conversations captured yet.</Text>}
          </ScrollView>
        </View>
      ) : null}

      <Modal
        visible={Boolean(updateInfo)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isDownloadingUpdate) setUpdateInfo(null);
        }}
      >
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>Update Available</Text>
            <Text style={s.modalSubtitle}>
              v{updateInfo?.remote?.versionName} (Build {updateInfo?.remote?.versionCode}) • Current: Build {updateInfo?.installed?.versionCode}
            </Text>
            <Text style={s.modalChangelog}>
              {updateInfo?.remote?.changelog || 'New improvements and bug fixes available.'}
            </Text>

            {needsInstallPerm && (
              <View style={s.permWarningBox}>
                <Text style={s.permWarningText}>
                  Enable "Install unknown apps" for this app in Android Settings, then tap Update Now again.
                </Text>
                <TouchableOpacity
                  style={[s.actionBtn, { backgroundColor: '#f59e0b', marginTop: 8 }]}
                  onPress={openUnknownAppSourcesSettings}
                >
                  <Text style={{ color: '#000', fontWeight: 'bold' }}>ALLOW UNKNOWN APPS</Text>
                </TouchableOpacity>
              </View>
            )}

            {isDownloadingUpdate && (
              <View style={s.progressBox}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <ActivityIndicator size="small" color="#22c55e" />
                  <Text style={{ color: '#fff', fontSize: 12 }}>
                    Downloading update... {downloadProgress}%
                  </Text>
                </View>
                <View style={s.progressTrack}>
                  <View style={[s.progressFill, { width: `${downloadProgress}%` }]} />
                </View>
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity
                style={[s.btn, { backgroundColor: '#333' }]}
                onPress={() => setUpdateInfo(null)}
                disabled={isDownloadingUpdate}
              >
                <Text style={{ color: '#fff', fontWeight: 'bold' }}>LATER</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.btn, { backgroundColor: '#22c55e' }]}
                onPress={handleInstallUpdate}
                disabled={isDownloadingUpdate}
              >
                <Text style={{ color: '#000', fontWeight: 'bold' }}>
                  {isDownloadingUpdate ? 'DOWNLOADING...' : 'UPDATE NOW'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000', padding: 16, paddingTop: 50 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 26, fontWeight: '900', color: '#fff' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  badgeText: { color: '#000', fontSize: 10, fontWeight: 'bold' },
  btn: { flex: 1, padding: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  logTitle: { color: '#444', fontSize: 11, fontWeight: 'bold', letterSpacing: 1, marginBottom: 6 },
  console: { flex: 1 },
  empty: { color: '#444', textAlign: 'center', marginTop: 40, fontStyle: 'italic' },
  
  settingsBox: { backgroundColor: '#111', padding: 20, borderRadius: 10, marginBottom: 20, borderWidth: 1, borderColor: '#333' },
  permissionBox: { backgroundColor: '#2a0000', padding: 20, borderRadius: 10, marginBottom: 20, borderWidth: 1, borderColor: '#f44' },
  settingsTitle: { color: '#fff', fontSize: 18, fontWeight: 'bold', marginBottom: 5 },
  settingsDesc: { color: '#aaa', fontSize: 12, marginBottom: 15 },
  input: { backgroundColor: '#222', color: '#0f0', padding: 12, borderRadius: 8, fontSize: 16, borderWidth: 1, borderColor: '#444' },

  // Chat List
  chatListItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#111' },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#25d366', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { color: '#000', fontSize: 20, fontWeight: 'bold' },
  chatListName: { color: '#fff', fontSize: 16, fontWeight: 'bold', flex: 1 },
  chatListTime: { color: '#888', fontSize: 11 },
  chatListMsg: { color: '#aaa', fontSize: 14, flex: 1, marginRight: 10 },
  unreadBadge: { backgroundColor: '#25d366', borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2, justifyContent: 'center', alignItems: 'center' },
  unreadText: { color: '#000', fontSize: 10, fontWeight: 'bold' },

  // Chat Detail
  chatHeader: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#111', borderRadius: 10, marginBottom: 10 },
  chatTitle: { color: '#fff', fontSize: 18, fontWeight: 'bold', flex: 1, textAlign: 'center' },
  chatBg: { flex: 1, backgroundColor: '#050505', borderRadius: 10, borderWidth: 1, borderColor: '#222' },
  bubbleRow: { flexDirection: 'row', marginBottom: 8 },
  bubbleRowLeft: { justifyContent: 'flex-start' },
  bubbleRowRight: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '80%', padding: 10, borderRadius: 12 },
  bubbleLeft: { backgroundColor: '#222', borderTopLeftRadius: 2 },
  bubbleRight: { backgroundColor: '#005c4b', borderTopRightRadius: 2 },
  groupSender: { color: '#25d366', fontSize: 11, fontWeight: 'bold', marginBottom: 2 },
  bubbleText: { color: '#fff', fontSize: 15 },
  bubbleTime: { color: '#888', fontSize: 10, textAlign: 'right', marginTop: 4 },
  actionBtn: { padding: 11, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  updateSection: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#222' },
  versionText: { color: '#888', fontSize: 12, textAlign: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#111', borderRadius: 12, padding: 20, borderWidth: 1, borderColor: '#333' },
  modalTitle: { color: '#fff', fontSize: 20, fontWeight: 'bold', marginBottom: 4 },
  modalSubtitle: { color: '#22c55e', fontSize: 12, fontWeight: 'bold', marginBottom: 12 },
  modalChangelog: { color: '#ccc', fontSize: 14, lineHeight: 20, backgroundColor: '#1a1a1a', padding: 12, borderRadius: 8 },
  permWarningBox: { marginTop: 12, padding: 10, backgroundColor: '#2a1a00', borderRadius: 8, borderWidth: 1, borderColor: '#f59e0b' },
  permWarningText: { color: '#fcd34d', fontSize: 12 },
  progressBox: { marginTop: 12 },
  progressTrack: { height: 8, backgroundColor: '#222', borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#22c55e' },
});
